# The farm API's volume gate (farm.py's api). Its one container serves many requests at once, and a volume reload
# refuses while any of them has a file open (ConflictError) and, when it goes ahead, takes /farm away from a request
# mid-write (PermissionError making a job's folder): finished renders' results were lost (GET out: 500) and new jobs
# failed to start (POST jobs: 500) whenever two agents rendered together. So requests that touch the volume share it,
# and a reload waits until none of them is in it.
#
# Uploads and other requests can keep the volume in use without a break, and a reload that waited for a gap sat behind
# them past Modal's 150 s web limit (GET out: 408, a finished cut lost). So a waiting reload holds new users back (it
# goes next), a reload that starts after a request asked for one serves that request too, and a wait has a limit (a
# 503, asked again). No Modal here: `vol` is anything with an awaitable `reload.aio()`, so test/farm_gate.py runs it
# against a stand-in.

import asyncio
import contextlib


class Gate:
    def __init__(self, vol, log=print):
        self.vol, self.log = vol, log
        self.users = 0
        self.reloading = False
        self.waiting = 0
        self.begun = 0  # reloads started
        self.fresh = 0  # the latest reload that worked, by its start
        self.cond = asyncio.Condition()

    @contextlib.asynccontextmanager
    async def use(self):
        async with self.cond:
            await self.cond.wait_for(lambda: not self.reloading and not self.waiting)
            self.users += 1
        try:
            yield
        finally:
            async with self.cond:
                self.users -= 1
                self.cond.notify_all()

    async def reload(self, wait: bool = True, within: "float | None" = None) -> bool:
        """the volume as other containers committed it; with wait=False skipped (False) while the volume is in use,
        and False when `within` seconds pass first"""
        async with self.cond:
            if not wait and (self.users or self.reloading or self.waiting):
                return False
            want = self.begun + 1
            self.waiting += 1
            try:
                ready = lambda: self.fresh >= want or (not self.users and not self.reloading)
                if within is None:
                    await self.cond.wait_for(ready)
                else:
                    await asyncio.wait_for(self.cond.wait_for(ready), within)
            except asyncio.TimeoutError:
                return False
            finally:
                self.waiting -= 1
                self.cond.notify_all()
            if self.fresh >= want:
                return True
            self.reloading = True
            self.begun += 1
            mine = self.begun
        ok = False
        try:
            for pause in (0.5, 1, 2, 4, 0):
                try:
                    await self.vol.reload.aio()
                    ok = True
                    return True
                except Exception as e:  # modal.exception.ConflictError: a file open elsewhere in this container
                    if not pause:
                        self.log(f"raea farm: the volume wouldn't reload: {e}")
                        return False
                    await asyncio.sleep(pause)
            return False
        finally:
            async with self.cond:
                self.reloading = False
                if ok:
                    self.fresh = mine
                self.cond.notify_all()
