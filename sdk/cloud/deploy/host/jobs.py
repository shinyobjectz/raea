"""The host farm's jobs (farm_host.py), kept on its disk so a restart loses none:

    jobs/ID/job.json      {args, media, key, build, tries, refs, at}
    jobs/ID/work, named   the project, and its takes by name (hard links into blobs/, farm_media.named)
    jobs/ID/log.ndjson    its output; exit: its code, written last
    blobs/OID             media by hash, the oldest unused let go over CACHE_GB
    builds/COMMIT         raea's main builds, unpacked; the newest runs a job whose agent VM names none
    floors/CALL           a finished cut's floor, measured beside the job's end

A job runs in a container with no way to this machine but its own folder: no token, no Docker, no other job. One cut
off by a restart runs again, twice at most."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

import farm_media
from waits import Waits

IMAGE = os.environ.get("RAEA_HOST_IMAGE", "raea-host:1")
AT_ONCE = int(os.environ.get("RAEA_HOST_AT_ONCE", "2"))
CPUS = os.environ.get("RAEA_HOST_CPUS", "10")
# the threads renders and indexing keep to: four are left for agents and this server, so a chat answers while both run
# (two full renders: an agent's own work took 5 s in place of 11). Kata gives a machine no CPU share to set
THREADS = f"0-{max(0, (os.cpu_count() or 1) - 5)}"
MEMORY = os.environ.get("RAEA_HOST_MEMORY", "18g")
CACHE_GB = float(os.environ.get("RAEA_HOST_CACHE_GB", "180"))
FREE_GB = float(os.environ.get("RAEA_HOST_FREE_GB", "40"))
NODE = "/dev/dri/renderD128"
TRIES = 2
ALONE_S = 120.0  # a job nobody follows for this long is stopped: its agent was, or its machine
KEEP_S = 3600  # a finished job nobody dropped, as the farm keeps it
MOST_S = int(os.environ.get("RAEA_HOST_MOST_S", "3600"))
# as farm.py's image sets them, on this machine's Intel GPU
# raea's own models, sent once (host.sh models): what no public source serves, and the sound effects' model
MODELS = {"RAEA_MODELS": "/models/raea", "RAEA_SAO": "/models/sao"}
ENV = {**MODELS, "WGPU_BACKEND": "vulkan", "VK_DRIVER_FILES": "/usr/share/vulkan/icd.d/intel_icd.json", "RAEA_CLIP_CHECK": "0",
       "RAEA_AUDIO_MUTE": "1", "RAEA_GOAL_RENDER": "0", "RAEA_PAGE_GOOGLE_FONTS": "1", "RAEA_LOCAL_AUTOSETUP": "0",
       "RAEA_MEDIA": "ffmpeg", "RAEA_RECORD": "off",
       "HOME": "/tmp/home", "XDG_RUNTIME_DIR": "/tmp", "XDG_CACHE_HOME": "/cache/xdg", "MESA_SHADER_CACHE_DIR": "/cache/mesa",
       "RAEA_BUNDLE_CACHE": "/tmp/raea-bundles", "RAEA_HOME": "/opt/raea/share/raea", "PATH": "/opt/raea/bin:/usr/local/bin:/usr/bin:/bin"}


def hexes(s: str, n: int) -> bool:
    return bool(re.fullmatch(r"[0-9a-f]{%d}" % n, s))


def put(path: Path, data) -> None:
    """a small file whole or not at all, on the disk before it counts"""
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}")
    with open(tmp, "w") as f:
        f.write(data if isinstance(data, str) else json.dumps(data))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def snapshot(d: Path) -> dict:
    out = {}
    for base, dirs, files in os.walk(d):
        if base == str(d):
            dirs[:] = [x for x in dirs if x != ".git"]
        for f in files:
            p = os.path.join(base, f)
            try:
                s = os.stat(p)
            except OSError:
                continue
            out[os.path.relpath(p, d)] = f"{s.st_size}:{s.st_mtime_ns}"
    return out


class Build:
    def __init__(self, dir: Path):
        self.dir, self.name = dir, dir.name
        self.version = (dir / "VERSION").read_text().strip()


class Blobs:
    def __init__(self, dir: Path):
        self.dir = dir
        dir.mkdir(parents=True, exist_ok=True)

    def has(self, oid: str, size: int) -> bool:
        p = self.dir / oid
        try:
            if not hexes(oid, 64) or p.stat().st_size != size:
                return False
            os.utime(p)  # used now: let go last
            return True
        except OSError:
            return False

    def trim(self, most: float) -> int:
        """the oldest let go until `most` bytes are left; one a job still names (a second link) stays"""
        held = sorted((s.st_mtime, s.st_size, s.st_nlink, p) for p in self.dir.iterdir() if hexes(p.name, 64) and (s := p.stat()))
        total, gone = sum(h[1] for h in held), 0
        for _, size, links, p in held:
            if total <= most:
                break
            if links == 1:
                p.unlink(missing_ok=True)
                total, gone = total - size, gone + 1
        for p in self.dir.glob("*.part-*"):
            if time.time() - p.stat().st_mtime > 7200:
                p.unlink(missing_ok=True)
        return gone


class Job:
    def __init__(self, dir: Path):
        self.dir, self.id, self.work = dir, dir.name, dir / "work"
        self.meta = self.read("job.json", {})

    def read(self, name, otherwise=None):
        try:
            return json.loads((self.dir / name).read_text())
        except (OSError, ValueError):
            return otherwise

    def save(self):
        put(self.dir / "job.json", self.meta)

    @property
    def exit(self):
        return self.read("exit")

    def log(self) -> list:
        try:
            text = (self.dir / "log.ndjson").read_text()
        except OSError:
            return []
        return [json.loads(x) for x in text[: text.rfind("\n") + 1].splitlines()]

    def say(self, text: str, err=False):
        with open(self.dir / "log.ndjson", "a") as f:
            f.write(json.dumps({"err" if err else "out": text if text.endswith("\n") else text + "\n"}) + "\n")

    def send(self, objects) -> dict:
        """the job's media PUT to R2, each first held against the hash it was listed with"""
        listed = {m["path"]: m["oid"] for m in self.read("media.json", [])}
        for o in objects:
            if o.get("path") not in listed or farm_media.sha256(self.work / o["path"]) != listed[o["path"]]:
                raise ValueError(f"media: {o.get('path')!r}")
        return farm_media.upload(str(self.work), objects, print)


class Jobs:
    device = "Intel UHD Graphics 770"

    def __init__(self, root: Path, docker=("docker",)):
        self.root, self.docker = root, list(docker)
        self.dir, self.floors, self.cache = root / "jobs", root / "floors", root / "cache"
        for d in (self.dir, self.floors, self.cache / "xdg", self.cache / "mesa", root / "builds"):
            d.mkdir(parents=True, exist_ok=True)
        self.blobs, self.waits = Blobs(root / "blobs"), Waits(root)
        self.lock, self.wake = threading.Lock(), threading.Condition()
        self.queue: list[str] = []
        self.running: set[str] = set()
        self.dropped: set[str] = set()
        self.followed: dict[str, float] = {}

    # what a request asks

    def get(self, id: str):
        d = self.dir / id
        return Job(d) if re.fullmatch(r"[0-9a-f-]{36}", id) and (d / "job.json").exists() else None

    def build(self, name=None) -> Build:
        """the agent VM's own build when it names one held here, else the newest"""
        held = sorted((d for d in (self.root / "builds").iterdir() if (d / "VERSION").exists()), key=lambda d: d.stat().st_mtime)
        named = [d for d in held if name and hexes(name[:10], 10) and d.name == name[:10]]
        if not held:
            raise RuntimeError("no build")
        return Build((named or held)[-1])

    def full(self, more=0) -> bool:
        return shutil.disk_usage(self.root).free - more < FREE_GB * 1e9 / 2

    def load(self) -> dict:
        waits = [time.time() - j.meta["at"] for i in list(self.queue) if (j := self.get(i))]
        return {"running": len(self.running), "waiting": len(self.queue), "oldest_wait_s": round(max(waits, default=0)), "free_gb": round(shutil.disk_usage(self.root).free / 1e9)}

    def incoming(self, id: str) -> Path:
        d = self.root / "incoming"
        d.mkdir(exist_ok=True)
        return d / id

    def add(self, id: str, args: list, media: bool, key: str, build) -> str:
        """the job for this folder: the one already here when an agent VM sends the same bytes again (its answer was lost)"""
        with self.lock:
            for d in self.dir.iterdir():
                j = Job(d)
                if j.meta.get("key") == key and j.id not in self.dropped:
                    j.meta["refs"] += 1
                    j.save()
                    self.followed[j.id] = time.time()
                    return j.id
            d = self.dir / id
            (d / "work").mkdir(parents=True)
            (d / "named").mkdir()
            x = subprocess.run(["tar", "-xf", self.incoming(id), "-C", d / "work", "--no-same-owner", "--no-same-permissions"], capture_output=True, text=True)
            if x.returncode:
                shutil.rmtree(d, ignore_errors=True)
                raise ValueError(x.stderr.strip()[-300:])
            j = Job(d)
            j.meta = {"args": args, "media": media, "key": key, "build": self.build(build).name, "tries": 0, "refs": 1, "at": time.time()}
            j.save()
        self.followed[id] = time.time()
        with self.wake:
            self.queue.append(id)
            self.wake.notify()
        return id

    def drop(self, id: str, all=False):
        """one agent VM done with it (or `all`): a job still running is stopped, and the last one's folder goes"""
        with self.lock:
            j = self.get(id)
            if not j or id in self.dropped:
                return
            j.meta["refs"] = 0 if all else j.meta["refs"] - 1
            if j.meta["refs"] > 0:
                return j.save()
            self.dropped.add(id)
        with self.wake:
            if id in self.queue:
                self.queue.remove(id)
                self.waits.began(id, j.meta["args"][0], time.time() - j.meta["at"])  # given up on, but it waited
        if id in self.running:
            self.kill(id)  # its worker removes the folder
        else:
            self.forget(id)

    def forget(self, id: str):
        shutil.rmtree(self.dir / id, ignore_errors=True)
        self.dropped.discard(id)
        self.followed.pop(id, None)

    def floor(self, call: str):
        """a floor's answer, {} while it's measured, None for a call that isn't one"""
        p = self.floors / f"{call}.json"
        if not hexes(call, 32) or not (self.floors / call).exists() and not p.exists():
            return None
        return json.loads(p.read_text()) if p.exists() else {}

    # the work

    def start(self):
        for d in sorted(self.dir.iterdir(), key=lambda d: d.stat().st_mtime):
            j = Job(d)
            if not j.meta:  # cut off while it was unpacked: its agent VM had no id yet
                shutil.rmtree(d, ignore_errors=True)
            elif j.exit is None:
                self.kill(j.id)
                self.followed[j.id] = time.time()
                self.queue.append(j.id)
        for d in self.floors.iterdir():
            if d.is_dir():
                put(self.floors / f"{d.name}.json", {"refused": "restarted"})
                shutil.rmtree(d, ignore_errors=True)
        for _ in range(AT_ONCE):
            threading.Thread(target=self.worker, daemon=True).start()
        threading.Thread(target=self.keeper, daemon=True).start()
        threading.Thread(target=self.alone, daemon=True).start()

    def worker(self):
        while True:
            with self.wake:
                self.wake.wait_for(lambda: self.queue)
                id = self.queue.pop(0)
                self.running.add(id)
            try:
                self.one(self.get(id))
            except Exception as e:  # this job's own failure
                j = self.get(id)
                if j and j.exit is None:
                    j.say(f"raea host: {e!r}", err=True)
                    self.end(j, 1, [])
            finally:
                self.running.discard(id)
                if id in self.dropped:
                    self.forget(id)

    def alone(self):
        while True:
            threading.Event().wait(min(10, ALONE_S / 4))
            for id in [*self.queue, *self.running]:
                if time.time() - self.followed.get(id, 0) > ALONE_S and id not in self.dropped:
                    self.drop(id, all=True)

    def keeper(self):
        while True:
            now = time.time()
            for d in self.dir.iterdir():
                try:
                    if now - (d / "exit").stat().st_mtime > KEEP_S:
                        self.forget(d.name)
                except OSError:
                    pass
            for p in self.floors.glob("*.json"):
                if now - p.stat().st_mtime > KEEP_S:
                    p.unlink(missing_ok=True)
            free = shutil.disk_usage(self.root).free
            used = sum(p.stat().st_size for p in self.blobs.dir.iterdir())
            self.blobs.trim(min(CACHE_GB * 1e9, used + free - FREE_GB * 1e9))
            threading.Event().wait(300)

    def kill(self, id: str):
        subprocess.run([*self.docker, "rm", "-f", f"raea-job-{id}"], capture_output=True)

    @property
    def models(self) -> list:
        at = self.root.parent / "models"
        return ["-v", f"{at}:/models:ro"] if at.exists() else []

    def container(self, name: str, build: Build, work: Path, cmd: list, named: Path | None = None) -> list:
        """raea in a container that holds one job: its folder to write, its takes and the build to read, one render node"""
        gpu = ["--device", f"{NODE}:{NODE}", "--group-add", str(os.stat(NODE).st_gid)] if os.path.exists(NODE) else []
        return [*self.docker, "run", "--rm", "--init", "--pull=never", "--name", name, "--cap-drop=ALL", "--security-opt=no-new-privileges",
                "--read-only", "--tmpfs", "/tmp:rw,exec,size=6g,mode=1777", "--memory", MEMORY, "--cpus", CPUS, f"--cpuset-cpus={THREADS}", "--pids-limit=1024",
                "--network", os.environ.get("RAEA_HOST_NETWORK", "raea-jobs"), "--user", f"{os.getuid()}:{os.getgid()}", *gpu,
                "-v", f"{build.dir}:/opt/raea:ro", *self.models, "-v", f"{self.cache}:/cache", "-v", f"{work}:{work}", *(["-v", f"{named}:{named}:ro"] if named else []),
                *(x for k, v in ENV.items() for x in ("-e", f"{k}={v}")), "-w", str(work), IMAGE, *cmd]

    def one(self, j: Job):
        with self.lock:  # read anew: an agent VM that sent the same bytes since is counted in it
            j.meta = j.read("job.json", j.meta)
            spent = j.meta["tries"] >= TRIES
            if not spent:
                j.meta["tries"] += 1
                j.save()
        if spent:
            j.say(f"raea host: cut off {TRIES} times", err=True)
            return self.end(j, 1, [])
        args, build = j.meta["args"], self.build(j.meta["build"])
        if j.meta["tries"] == 1:
            waited = time.time() - j.meta["at"]
            j.say(f"raea host: raea {' '.join(args)} ({build.version}); waited {waited:.1f} s")
            self.waits.began(j.id, args[0], waited)
        else:
            j.say("raea host: restarted, so this runs again")
        if not (j.dir / "before.json").exists():
            self.media(j)
        if j.id in self.dropped:
            return
        t = time.time()
        code = self.run(j, self.container(f"raea-job-{j.id}", build, j.work, ["raea", *args], j.dir / "named"))
        j.say(f"raea host: rendered in {time.time() - t:.1f} s, exit {code}")
        self.waits.ended(j.id, time.time() - t)
        if j.id in self.dropped:
            return
        if code == 0:
            self.measure(j, build)
        before, after = j.read("before.json", {}), snapshot(j.work)
        self.end(j, code, [p for p, v in after.items() if before.get(p) != v])

    def media(self, j: Job):
        """its media in place. Its list is kept aside first: fetch takes it out, and a restart needs it again"""
        listed, kept = j.work / farm_media.MANIFEST, j.dir / "objects.json"
        if listed.exists():
            put(kept, listed.read_text())
        elif kept.exists():
            shutil.copyfile(kept, listed)
        farm_media.fetch(str(j.work), str(self.blobs.dir), j.say)
        farm_media.unlink_written(str(j.work), j.meta["args"], j.say)
        put(j.dir / "before.json", snapshot(j.work))
        kept.unlink(missing_ok=True)  # its links are signed: gone once used

    def run(self, j: Job, cmd: list) -> int:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        late = threading.Timer(MOST_S, self.kill, [j.id])
        late.start()
        err = threading.Thread(target=lambda: [j.say(x, err=True) for x in p.stderr])
        err.start()
        for line in p.stdout:
            j.say(line)
        err.join()
        code = p.wait()
        late.cancel()
        return code

    def end(self, j: Job, code: int, changed: list):
        """its files listed and its media hashed, then its exit: an agent VM that sees the exit finds all of them"""
        media = farm_media.outputs(str(j.work), changed) if j.meta["media"] else []
        kept = {m["path"] for m in media}
        put(j.dir / "media.json", media)
        put(j.dir / "changed.txt", "".join(p + "\n" for p in changed if p not in kept))
        put(j.dir / "exit", code)

    def measure(self, j: Job, build: Build):
        """farm.py's floor_here: the cut and its manifest linked aside, measured while the agent VM fetches the rest"""
        a = j.meta["args"]
        if a[0] != "render" or "-o" not in a or "--manifest" not in a:
            return
        out, man = (j.work / a[a.index(f) + 1] for f in ("-o", "--manifest"))
        if out.suffix != ".mp4" or not out.is_file() or not man.is_file():
            return
        call = uuid.uuid4().hex
        aside = self.floors / call
        aside.mkdir()
        shutil.copyfile(out, aside / "cut.mp4")
        shutil.copyfile(man, aside / "cut.render.json")
        out.with_suffix(".floor-call").write_text(call)

        def go():
            try:
                cmd = ["raea", "check-source", "floor", "cut.mp4", "--manifest", "cut.render.json", "-o", "floor.json"]
                r = subprocess.run(self.container(f"raea-floor-{call}", build, aside, cmd), capture_output=True, text=True, timeout=600)
                got = json.loads((aside / "floor.json").read_text())
                put(self.floors / f"{call}.json", {"raea": build.version, "findings": got.get("findings", [])})
            except Exception as e:
                put(self.floors / f"{call}.json", {"refused": repr(e)[-300:]})
            finally:
                shutil.rmtree(aside, ignore_errors=True)

        threading.Thread(target=go, daemon=True).start()
