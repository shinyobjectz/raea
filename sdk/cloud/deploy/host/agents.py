"""The agents of one workspace, on its own server: each project has a virtual machine of its own (Kata Containers) while
it is at work, and none otherwise. Nobody makes one, keeps one or counts them: a project's id is its address
(farm_host.py /agents/ID/...), the first request starts its machine, and the server inside ends it once nothing has gone
on for a few minutes (server/idle.ts).

    agents/ID/home        the project's home: its folder and its agent's session, all a machine leaves behind
    agents/ID/agent.json  {at: last used, saved: when its home was last put in R2, dirty: used since,
                          homes: whose homes in R2 it is one of, and what opens them (door.ts homesSig),
                          sha: the hash of R2's copy it was last the same as}

The home is kept in R2 by the door (door.ts /v1/homes), which holds the bucket, under its workspace's key: any server of
the workspace brings it back. This server opens the homes it was asked for and has no key of the store's. One idle for KEEP_DAYS goes from this disk, sooner when the disk is short, never before it is
saved; the next request brings it back. A machine sees its own home, raea, the web, and the farm on FARM_PORT with a
pass of its own; fence.sh keeps it from the rest of this server."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import shlex
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from jobs import MODELS

MOST = int(os.environ.get("RAEA_HOST_AGENTS", "6"))
MEMORY, CPUS = os.environ.get("RAEA_HOST_AGENT_MEMORY", "3g"), os.environ.get("RAEA_HOST_AGENT_CPUS", "2")
ROOM_GB = float(os.environ.get("RAEA_HOST_AGENT_ROOM_GB", "8"))  # none starts with less memory than this left
IDLE_MIN = os.environ.get("RAEA_HOST_AGENT_IDLE_MIN", "3")
KEEP_DAYS = float(os.environ.get("RAEA_HOST_AGENT_KEEP_DAYS", "7"))
FREE_GB = float(os.environ.get("RAEA_HOST_FREE_GB", "40"))
IMAGE, RUNTIME, NETWORK = "raea-agent:1", os.environ.get("RAEA_HOST_AGENT_RUNTIME", "io.containerd.kata.v2"), "raea-agents"
GATEWAY, FARM_PORT = "172.30.0.1", 8092
START_S = 120
QUIET_S = 30  # asked nothing for this long and doing nothing: its place may go to a project that waits
PART = 64 << 20  # a home goes to the door in parts: a Worker takes no larger body than 100 MB
ID = re.compile(r"[a-z0-9][a-z0-9_-]{2,63}")
HOMES = re.compile(r"[0-9a-f]{32}\.[0-9a-f]{64}")
# what is made again by itself, and a machine's own leavings
SKIP = ["./.cache", "./.npm", "./tmp", "node_modules", ".raea-precheck",
        # the workspace's sign-ins, written again for each run (server/agent-env.ts): never kept with a project
        "auth.json", ".credentials.json", "*oauth*token*", "*oauth_creds*"]


class Full(Exception):
    """no room for another machine now: the project waits its turn"""


def free_memory() -> float:
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) / 1e6
    return 0


class Agents:
    def __init__(self, root: Path, jobs, token: str, door: str = "", docker=("docker",), memory=free_memory):
        self.dir, self.jobs, self.token, self.door, self.docker, self.memory = root / "agents", jobs, token, door.rstrip("/"), list(docker), memory
        self.dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.locks: dict[str, threading.RLock] = {}
        self.saving = threading.Lock()
        self.at: dict[str, str] = {}  # each machine that is up: its address
        self.starting: set[str] = set()
        self.asking: dict[str, int] = {}  # requests and sockets open to each now
        self.asked: dict[str, float] = {}  # when each was last asked something
        self.refused: dict[str, float] = {}  # when each that waits for a place first found none

    # who may ask what

    def pass_(self, what: str, id: str) -> str:
        """`agent`: a project's machine is asked with it; `farm`: the machine asks the farm with it"""
        return hmac.new(self.token.encode(), f"{what}:{id}".encode(), "sha256").hexdigest()

    def farm_pass(self, given: str) -> bool:
        """whether this is the farm pass of a machine that is up"""
        return any(hmac.compare_digest(self.pass_("farm", id), given) for id in [*self.at, *self.starting])

    # one project's machine

    def one(self, id: str) -> threading.RLock:
        with self.lock:
            return self.locks.setdefault(id, threading.RLock())

    def meta(self, id: str) -> dict:
        try:
            return json.loads((self.dir / id / "agent.json").read_text())
        except (OSError, ValueError):
            return {}

    def note(self, id: str, **now):
        p = self.dir / id / "agent.json"
        tmp = p.with_suffix(".new")
        tmp.write_text(json.dumps({**self.meta(id), **now}))
        os.replace(tmp, p)

    def answers(self, at: str) -> bool:
        try:
            with urllib.request.urlopen(f"{at}/healthz", timeout=3) as r:
                return r.status == 200
        except OSError:
            return False

    def inspect(self, id: str) -> str | None:
        """the address of the machine docker has up for this project"""
        r = subprocess.run([*self.docker, "port", f"raea-agent-{id}", "8080/tcp"], capture_output=True, text=True)
        return f"http://{r.stdout.split()[0]}" if r.returncode == 0 and r.stdout.strip() else None

    def up(self, id: str, homes: str) -> str:
        """the address of the project's machine, started now when there is none"""
        if not ID.fullmatch(id) or not HOMES.fullmatch(homes):
            raise ValueError("no such project")
        at = self.at.get(id)
        if at and self.whose(id, homes) and self.answers(at):
            return at
        with self.one(id):
            at = self.at.get(id)
            if at and not self.whose(id, homes):  # this server was another workspace's: theirs is put away first
                self.end(id)
            elif at and self.answers(at):  # another request started it
                return at
            self.at.pop(id, None)
            with self.lock:
                while not self.room():
                    idle = self.idle()
                    if self.jobs.full() or not idle:
                        self.refused.setdefault(id, time.time())
                        raise Full
                    self.end(idle[0])
                self.starting.add(id)
            try:
                since = self.refused.pop(id, None)
                if since:
                    self.jobs.waits.began(id, "agent", time.time() - since)
                self.at[id] = self.begin(id, homes)
                return self.at[id]
            finally:
                self.starting.discard(id)

    def whose(self, id: str, homes: str) -> bool:
        return self.meta(id).get("homes", homes) == homes

    def room(self) -> bool:
        return len(set(self.at) | self.starting) < MOST and self.memory() >= ROOM_GB and not self.jobs.full()

    @contextmanager
    def use(self, id: str):
        """a request or socket open to a project's machine, from before it starts until it's answered"""
        self.asking[id] = self.asking.get(id, 0) + 1
        try:
            yield
        finally:
            self.asked[id] = time.time()
            self.asking[id] -= 1

    def idle(self) -> list[str]:
        """the machines doing nothing (server/idle.ts `doing`), the longest so first"""
        def still(id: str) -> bool:
            if self.asking.get(id) or time.time() - self.asked.get(id, 0) < QUIET_S:
                return False
            try:
                with urllib.request.urlopen(urllib.request.Request(f"{self.at[id]}/v1/health", headers={"authorization": f"Bearer {self.pass_('agent', id)}"}), timeout=5) as r:
                    return json.loads(r.read()).get("doing", "") is None
            except (OSError, ValueError, KeyError):
                return False
        return [id for id in sorted(self.at, key=lambda x: self.asked.get(x, 0)) if still(id)]

    def end(self, id: str):
        self.at.pop(id, None)
        subprocess.run([*self.docker, "stop", "-t", "20", f"raea-agent-{id}"], capture_output=True)
        self.kill(id)

    def begin(self, id: str, homes: str) -> str:
        self.kill(id)
        home = self.dir / id / "home"
        if not self.whose(id, homes):
            try:
                self.save(id)
            except OSError as e:
                raise RuntimeError(f"what was here isn't put away: {e}")
            self.forget(id)
        home.parent.mkdir(exist_ok=True)
        self.note(id, homes=homes)
        if home.exists() and not self.meta(id).get("dirty") and self.newer(id):  # it has been on another server since
            self.as_root(home.parent, "rm", "-rf", "home")
        if not home.exists():
            self.bring(id)
        self.note(id, at=time.time(), dirty=True)
        build = self.jobs.build()
        env = {"RAEA_CLOUD_TOKEN": self.pass_("agent", id), "RAEA_CLOUD_GPU_URL": f"http://{GATEWAY}:{FARM_PORT}", "RAEA_CLOUD_GPU_TOKEN": self.pass_("farm", id),
               "RAEA_CLOUD_IDLE_STOP_MIN": IDLE_MIN, "RAEA_API": "https://api.raea.cloud", **MODELS}
        # its passes by name: a value on a command line is every process's to read
        cmd = [*self.docker, "run", "-d", "--rm", "--pull=never", "--name", f"raea-agent-{id}", "--runtime", RUNTIME, "--memory", MEMORY, "--cpus", CPUS, "--pids-limit=4096",
               "--network", NETWORK, "-p", "127.0.0.1::8080", "-v", f"{home}:/home/raea", "-v", f"{build.dir}:/opt/raea:ro", *self.jobs.models, "-v", "/etc/raea-agent-resolv.conf:/etc/resolv.conf:ro",
               *(x for k in env for x in ("-e", k)), IMAGE]
        r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, **env})
        if r.returncode:
            raise RuntimeError(r.stderr.strip()[-300:])
        end = time.time() + START_S
        while time.time() < end:
            at = self.inspect(id)
            if not at:
                raise RuntimeError("the machine stopped as it started")
            if self.answers(at):
                return at
            threading.Event().wait(0.2)
        self.kill(id)
        raise RuntimeError(f"the machine did not answer in {START_S} s")

    def kill(self, id: str):
        subprocess.run([*self.docker, "rm", "-f", f"raea-agent-{id}"], capture_output=True)

    def as_root(self, d: Path, *cmd: str) -> subprocess.CompletedProcess:
        """a home's files are its machine's user's, not this service's: packed, unpacked and removed in a container"""
        return subprocess.run([*self.docker, "run", "--rm", "--pull=never", "--network", "none", "--user", "0", "-v", f"{d}:/d", "-w", "/d", "--entrypoint", cmd[0], IMAGE, *cmd[1:]], capture_output=True, text=True)

    def forget(self, id: str):
        self.as_root(self.dir / id, "rm", "-rf", "home", "home.new", "home.tar.zst", "save.tar.zst")
        shutil.rmtree(self.dir / id, ignore_errors=True)

    def drop(self, id: str, homes: str):
        """a project deleted: its machine, its home here and in R2"""
        if not ID.fullmatch(id) or not HOMES.fullmatch(homes) or not self.whose(id, homes):
            raise ValueError("no such project")
        with self.one(id):
            self.at.pop(id, None)
            self.refused.pop(id, None)
            self.kill(id)
            if self.door:
                (self.dir / id).mkdir(exist_ok=True)
                self.note(id, homes=homes)
                self.ask("DELETE", id).close()
            self.forget(id)

    def load(self) -> dict:
        up = len(set(self.at) | self.starting)
        return {"running": up, "most": MOST, "room": self.room() or (not self.jobs.full() and bool(self.idle())), "free_memory_gb": round(self.memory(), 1), "held": self.held()}

    def held(self) -> list[str]:
        """the projects only this server can answer for: up now, waiting for a place here, or not yet all in R2. Any
        other opens anywhere"""
        waits = [id for id in list(self.refused) if time.time() - self.asked.get(id, 0) < QUIET_S]
        return sorted({*self.at, *self.starting, *waits, *(d.name for d in self.dir.iterdir() if (d / "home").exists() and self.meta(d.name).get("dirty"))})

    # homes, to R2 and back

    def ask(self, method: str, id: str, query="", body: bytes | None = None):
        homes = self.meta(id)["homes"]
        req = urllib.request.Request(f"{self.door}/v1/homes/{homes.split('.')[0]}/{id}{query}", body, {"x-raea-homes": homes, "authorization": f"Bearer {hmac.new(self.token.encode(), b'homes', 'sha256').hexdigest()}", "user-agent": "raea-host/1"}, method=method)
        return urllib.request.urlopen(req, timeout=300)

    def newer(self, id: str) -> bool:
        """whether R2's copy is another than the one here was last the same as"""
        if not self.door:
            return False
        try:
            with self.ask("HEAD", id) as a:
                return a.headers.get("x-raea-sha256") != self.meta(id).get("sha")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            raise RuntimeError(f"the saved home: {e.code}")

    def save(self, id: str):
        """the home into R2 whole: its parts, then the one call that puts them in place of the last. Its machine can start
        again once it's packed: a message sent while a big home is on its way doesn't wait for it"""
        if not self.door:
            return
        d = self.dir / id
        tar = d / "save.tar.zst"
        try:
            with self.one(id):
                # still here, and still: a project deleted while this waited must not come back
                if id in self.at or not (d / "home").exists() or not self.meta(id).get("dirty"):
                    return
                began = time.time()
                r = self.as_root(d, "sh", "-c", f"umask 022; tar {' '.join(shlex.quote(f'--exclude={x}') for x in SKIP)} --zstd -cf save.tar.zst -C home .")
            if r.returncode:
                raise RuntimeError(r.stderr.strip()[-300:])
            with open(tar, "rb") as f:
                h = hashlib.file_digest(f, "sha256")
            with self.ask("POST", id, f"?start={h.hexdigest()}") as a:
                upload = json.loads(a.read())["upload"]
            parts, n = [], 0
            with open(tar, "rb") as f:
                while (piece := f.read(PART)) or not n:
                    n += 1
                    with self.ask("PUT", id, f"?upload={upload}&part={n}", piece) as a:
                        parts.append(json.loads(a.read()))
            with self.ask("POST", id, f"?upload={upload}", json.dumps({"parts": parts}).encode()) as a:
                a.read()
            with self.one(id):
                if not (d / "home").exists():
                    self.ask("DELETE", id).close()
                elif self.meta(id).get("at", 0) < began:  # not started since
                    self.note(id, saved=began, dirty=False, sha=h.hexdigest())
        finally:
            tar.unlink(missing_ok=True)  # the folder is this service's, whoever wrote the file

    def bring(self, id: str):
        """the home as R2 has it, or a new one; held against the hash it was saved with"""
        d = self.dir / id
        new = d / "home.new"
        self.as_root(d, "rm", "-rf", "home.new")
        new.mkdir()
        if self.door:
            tar, h = d / "home.tar.zst", hashlib.sha256()
            try:
                with self.ask("GET", id) as a, open(tar, "wb") as f:
                    while piece := a.read(1 << 20):
                        h.update(piece)
                        f.write(piece)
                    want = a.headers.get("x-raea-sha256")
                    self.note(id, sha=want)
                if h.hexdigest() != want:
                    raise RuntimeError("the saved home came back changed")
                r = self.as_root(d, "tar", "--zstd", "-xpf", "home.tar.zst", "-C", "home.new")
                if r.returncode:
                    raise RuntimeError(r.stderr.strip()[-300:])
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise RuntimeError(f"the saved home: {e.code}")
            finally:
                tar.unlink(missing_ok=True)
        os.replace(new, d / "home")

    # kept going

    def start(self):
        for d in self.dir.iterdir():
            if at := self.inspect(d.name):  # up since before this service was restarted
                self.at[d.name] = at
        threading.Thread(target=self.keeper, daemon=True).start()

    def keeper(self):
        while True:
            try:
                self.keep()
            except Exception as e:
                print(f"raea host: agents: {e!r}", flush=True)
            threading.Event().wait(20)

    def keep(self):
        """the machines that ended seen, their homes saved, and the homes long idle let go"""
        for id in list(self.at):
            if not self.inspect(id):
                with self.one(id):
                    if not self.inspect(id):
                        self.at.pop(id, None)
        idle = []
        for d in list(self.dir.iterdir()):
            id = d.name
            if id in self.at or id in self.starting or not (d / "home").exists():
                continue
            m = self.meta(id)
            if m.get("dirty") and time.time() - m.get("failed", 0) > 300:
                try:
                    with self.saving:
                        self.save(id)
                except Exception as e:
                    if (d / "home").exists():
                        self.note(id, failed=time.time())
                    print(f"raea host: {id} not saved: {e!r}", flush=True)
            if self.door and not self.meta(id).get("dirty", True):
                idle.append((m.get("at", 0), id))
        for at, id in sorted(idle):
            if time.time() - at > KEEP_DAYS * 86400 or shutil.disk_usage(self.dir).free < FREE_GB * 1e9:
                with self.one(id):
                    if id not in self.at and not self.meta(id).get("dirty", True):
                        self.forget(id)
