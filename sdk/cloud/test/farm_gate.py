# The farm API's volume gate (deploy/modal/farm_gate.py) against a stand-in volume: python3 test/farm_gate.py from
# sdk/cloud. The property that lost cuts: no reload runs while a request is inside the volume, and none waits forever
# behind a stream of them. The stand-in records how many requests were inside at every reload, and every request
# records whether a reload was running as it went in.
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "deploy", "modal"))
from farm_gate import Gate  # noqa: E402


class Vol:
    """a volume whose reload takes a moment and notes the gate's users at its start and its end"""

    def __init__(self):
        self.gate = None
        self.reloads = 0
        self.running = False
        self.inside = []  # the gate's users at each reload's start and end: all 0
        self.starts = []  # when each reload started
        self.fail = 0  # the next reloads that refuse, as Modal's does while a file is open

    async def _reload(self):
        self.inside.append(self.gate.users)
        self.starts.append(asyncio.get_running_loop().time())
        self.running = True
        await asyncio.sleep(0.05)
        self.running = False
        self.inside.append(self.gate.users)
        if self.fail:
            self.fail -= 1
            raise RuntimeError("ConflictError: a file is open")
        self.reloads += 1

    class _R:
        def __init__(self, v):
            self.v = v

        async def aio(self):
            await self.v._reload()

    @property
    def reload(self):
        return Vol._R(self)


def gate():
    vol = Vol()
    g = Gate(vol, log=lambda s: None)
    vol.gate = g
    return g, vol


async def main():
    # 1. requests that overlap without a break (each 0.1 s, a new one every 0.02 s): a reload asked among them runs,
    # no request is inside the volume while it does, and none goes in after it was asked and before it ran
    g, vol = gate()
    stop = False
    entered_during = 0  # requests that went in while a reload ran
    entered = []  # when each request went in

    async def user():
        nonlocal entered_during
        async with g.use():
            entered.append(asyncio.get_running_loop().time())
            entered_during += vol.running
            await asyncio.sleep(0.1)

    async def stream():
        tasks = []
        while not stop:
            tasks.append(asyncio.create_task(user()))
            await asyncio.sleep(0.02)
        await asyncio.gather(*tasks)

    s = asyncio.create_task(stream())
    await asyncio.sleep(0.3)
    asked = asyncio.get_running_loop().time()
    ok = await g.reload(within=2)
    await asyncio.sleep(0.3)
    stop = True
    await s
    assert ok, "a reload behind a stream of requests gave up"
    assert vol.reloads == 1, f"{vol.reloads} volume reloads for one ask"
    assert vol.inside == [0, 0], f"requests inside the volume at the reload's start and end: {vol.inside}"
    assert entered_during == 0, f"{entered_during} requests went in while the volume reloaded"
    ran = vol.starts[0]
    jumped = sum(asked <= t <= ran for t in entered)
    assert jumped == 0, f"{jumped} requests went in after the reload was asked and before it ran"
    assert any(t > ran for t in entered), "no request went in after the reload"
    print(f"ok: a reload among a stream of requests ran with none inside ({len(entered)} requests)")

    # 2. ten reloads asked at once share: one or two volume reloads, and all True
    g, vol = gate()
    rs = await asyncio.gather(*[g.reload() for _ in range(10)])
    assert all(rs)
    assert 1 <= vol.reloads <= 2, f"10 asks made {vol.reloads} reloads"
    assert all(n == 0 for n in vol.inside)
    print(f"ok: 10 reloads asked together made {vol.reloads} volume reload(s)")

    # 3. a request that holds the volume past the limit: the reload gives up (False) without reloading under it, and
    # the gate still works after
    g, vol = gate()

    async def long_user():
        async with g.use():
            await asyncio.sleep(0.5)

    lu = asyncio.create_task(long_user())
    await asyncio.sleep(0.05)
    assert await g.reload(within=0.2) is False
    assert vol.reloads == 0 and vol.inside == [], "the volume reloaded under a request"
    await lu
    async with g.use():
        pass
    assert await g.reload(within=1) is True
    assert vol.inside == [0, 0]
    print("ok: a wait past its limit gives up, and the gate is usable after")

    # 4. wait=False while a reload is waiting: skipped, and the waiting one still runs once the request is out
    g, vol = gate()
    lu = asyncio.create_task(long_user())
    await asyncio.sleep(0.05)
    w = asyncio.create_task(g.reload())
    await asyncio.sleep(0.05)
    assert await g.reload(wait=False) is False
    await lu
    assert await w is True
    assert vol.reloads == 1 and vol.inside == [0, 0]
    print("ok: wait=False skips while a reload waits")

    # 5. a volume that refuses a reload (a file open elsewhere) is asked again, and the reload holds requests back
    # until it lands
    g, vol = gate()
    vol.fail = 1
    r = asyncio.create_task(g.reload())
    await asyncio.sleep(0.1)  # inside the first refusal's pause
    held = asyncio.create_task(user())
    await asyncio.sleep(0.1)
    assert not held.done() and entered_during == 0, "a request went in between a refused reload and its retry"
    assert await r is True
    await held
    assert vol.reloads == 1 and all(n == 0 for n in vol.inside)
    print("ok: a refused reload is tried again, with requests held back meanwhile")


asyncio.run(main())
