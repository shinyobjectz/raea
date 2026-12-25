"""The workspace's library on its own server, for index-run.ts (raea-platform) in place of the Modal apps raea-proxy and
raea-ingest: a video's 540p copy and a frame of it (library_media.py), a file's index (indexer/). All of them, and
the renders, read one copy of the file (originals.py): no job here fetches it for itself.
Each is a container that yields the CPU to a render. A job asked for before a restart is run again after it. Search
words are answered by one more, the indexer's own server (cloud-server.ts), kept up with its model loaded.

    library/ID/in.json     what was asked, its links signed: gone once it's done
    library/ID/out.json    its answer, a day
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import farm_media
from jobs import IMAGE, THREADS, Blobs, put
from originals import Gone, Originals, TooLarge
from waits import Waits

AT_ONCE = int(os.environ.get("RAEA_HOST_LIBRARY_AT_ONCE", "2"))
MOST_S = 3600
KEEP_S = 86400
TRIES = 2
FRAME_MOST = 2 << 30  # the largest file fetched for a frame alone: a phone's minute of 4K is about 400 MB
INDEXER = "raea-library:1"
SEARCH_PORT = int(os.environ.get("RAEA_HOST_SEARCH_PORT", "8091"))
MEDIA = Path(__file__).resolve().parent / "library_media.py"
# a job's own program: IN and OUT are files of its folder
RUNS = {
    "proxy": (IMAGE, ["python3", "-B", "/opt/library_media.py", "proxy"], "4g"),
    "frame": (IMAGE, ["python3", "-B", "/opt/library_media.py", "frame"], "2g"),
    "index": (INDEXER, ["node", "/app/cloud-cli.mjs"], "10g"),
}


class Library:
    def __init__(self, root: Path, docker=("docker",), waits: Waits | None = None, blobs: Blobs | None = None):
        self.dir, self.docker, self.waits = root / "library", list(docker), waits or Waits(root)
        self.blobs = blobs or Blobs(root / "blobs")
        self.originals = Originals(root, self.blobs)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.wake, self.queue = threading.Condition(), []
        self.pass_ = uuid.uuid4().hex

    def start(self):
        threading.Thread(target=self.search, daemon=True).start()
        for d in sorted(self.dir.iterdir(), key=lambda d: d.stat().st_mtime):
            if (d / "in.json").exists() and not (d / "out.json").exists():
                self.kill(d.name)
                self.queue.append(d.name)
        for _ in range(AT_ONCE):
            threading.Thread(target=self.worker, daemon=True).start()

    def add(self, kind: str, body: dict) -> str:
        id = str(uuid.uuid4())
        (self.dir / id).mkdir(mode=0o700)
        put(self.dir / id / "job.json", {"kind": kind, "tries": 0, "at": time.time()})
        put(self.dir / id / "in.json", body)
        with self.wake:
            self.queue.append(id)
            self.wake.notify()
        return id

    def search(self):
        """search words' server, made anew with this process's pass; Docker keeps it up"""
        subprocess.run([*self.docker, "rm", "-f", "raea-search"], capture_output=True)
        r = subprocess.run([*self.docker, "run", "-d", "--init", "--pull=never", "--name", "raea-search", "--restart=unless-stopped", "--cap-drop=ALL", "--security-opt=no-new-privileges",
                            "--read-only", "--tmpfs", "/tmp", "--memory", "4g", "--cpus=4", "--pids-limit=256", "-p", f"127.0.0.1:{SEARCH_PORT}:8080",
                            "-e", "RAEA_INGEST_TOKEN", INDEXER, "node", "/app/cloud-server.mjs"], capture_output=True, text=True, env={**os.environ, "RAEA_INGEST_TOKEN": self.pass_})
        if r.returncode:
            print(f"raea host: no search: {r.stderr.strip()[-300:]}", flush=True)

    def embed(self, texts: list) -> tuple[int, bytes]:
        q = urllib.request.Request(f"http://127.0.0.1:{SEARCH_PORT}/v1/embed", json.dumps({"texts": texts}).encode(), {"authorization": f"Bearer {self.pass_}", "content-type": "application/json"})
        try:
            with urllib.request.urlopen(q, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()
        except OSError as e:
            return 503, json.dumps({"error": f"search isn't up: {e}"}).encode()

    def answer(self, id: str):
        """as raea-proxy and raea-ingest say it; one this server never had, or no longer has, failed"""
        d = self.dir / id
        if not re.fullmatch(r"[0-9a-f-]{36}", id) or not d.is_dir():
            return {"state": "failed", "error": "no such job"}
        try:
            out = json.loads((d / "out.json").read_text())
        except OSError:
            return {"state": "running"}
        return {"state": "failed" if out.get("error") else "done", **out}

    def going(self) -> int:
        """its jobs not answered yet: what of a workspace's library one server is given next (raea cloud), and why it isn't
        taken away yet"""
        return sum((d / "job.json").exists() and not (d / "out.json").exists() for d in self.dir.iterdir())

    def worker(self):
        while True:
            with self.wake:
                self.wake.wait_for(lambda: self.queue)
                id = self.queue.pop(0)
            d = self.dir / id
            try:
                job = json.loads((d / "job.json").read_text())
                if job["tries"] >= TRIES:
                    out = {"error": f"cut off {TRIES} times"}
                else:
                    put(d / "job.json", {**job, "tries": job["tries"] + 1})
                    began = time.time()
                    if not job["tries"]:
                        self.waits.began(id, job["kind"], began - job.get("at", began))
                    out = self.run(d, job["kind"], "made.json")
                    # Node's fetch can crash as a large file's connection closes; a file's own failure is an answer, not this
                    if job["kind"] == "index" and out.get("error", "").startswith("stopped (1)"):
                        out = self.run(d, job["kind"], "made.json")
                    self.waits.ended(id, time.time() - began)
                put(d / "out.json", out)
            except Exception as e:  # this job's own failure
                put(d / "out.json", {"error": repr(e)[-300:]})
            (d / "in.json").unlink(missing_ok=True)
            shutil.rmtree(d / "named", ignore_errors=True)
            self.sweep()

    def original(self, d: Path, limit=None):
        """the job's file by its own name in the job's folder, read-only there: a link to the cache, which keeps it while it's named"""
        job = json.loads((d / "in.json").read_text())
        if "file" in job:  # in place before a restart
            return
        oid = self.originals.bring(job.pop("url"), job.pop("key", None), limit)
        name = re.sub(r"[^\w.-]+", "_", os.path.basename(job.get("name") or "file"))[-120:] or "file"
        at = farm_media.named(str(self.blobs.dir), oid, name, str(d / "named"))
        put(d / "in.json", {**job, "file": f"/job/{os.path.relpath(at, d)}", "sha256": oid})

    def run(self, d: Path, kind: str, name: str) -> dict:
        try:
            self.original(d)
        except Gone as e:
            return {"error": str(e), **({"fetched": e.status} if e.status else {})}
        r = self.container(d, kind, name)
        made = d / name
        if r.returncode or not made.exists():
            return {"error": f"stopped ({r.returncode}): {r.stderr.strip()[-300:]}"}
        return json.loads(made.read_text())

    def frame(self, body: dict) -> tuple[bytes | None, dict]:
        """a frame's JPEG, made while the caller waits; or why there's none"""
        d = self.dir / f"frame-{uuid.uuid4()}"
        d.mkdir(mode=0o700)
        try:
            put(d / "in.json", body)
            try:
                self.original(d, limit=FRAME_MOST)
            except Gone as e:
                return None, {"status": 502, "error": str(e)}
            except TooLarge as e:
                return None, {"status": 413, "error": str(e)}
            r = self.container(d, "frame", "frame.jpg", 300)
            if (d / "frame.jpg").exists() and not r.returncode:
                return (d / "frame.jpg").read_bytes(), {}
            said = d / "frame.jpg.json"
            return None, json.loads(said.read_text()) if said.exists() else {"status": 422, "error": f"stopped ({r.returncode})"}
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def container(self, d: Path, kind: str, name: str, most=MOST_S):
        image, program, memory = RUNS[kind]
        tmp = d / "tmp"  # on the disk: what's made of a take can be larger than memory
        tmp.mkdir(exist_ok=True)
        # what's said goes out through door.ts, by a pass good for that alone: Groq's key is never here
        # six threads: a shot in 5.5 s, 22 with one and 7 with fourteen (i5-13500, 2026-12-24); its own guess here is two
        words = ["-e", "RAEA_LIBRARY_WORDS_URL", "-e", "RAEA_LIBRARY_WORDS_PASS", "-e", "RAEA_LIBRARY_THREADS=6"] if kind == "index" else []
        cmd = [*self.docker, "run", "--rm", "--init", "--pull=never", "--name", f"raea-library-{d.name}", "--cap-drop=ALL", "--security-opt=no-new-privileges",
               "--read-only", "--memory", memory, "--cpus=8", f"--cpuset-cpus={THREADS}", "--cpu-shares=128", "--pids-limit=512", "--network", os.environ.get("RAEA_HOST_NETWORK", "raea-jobs"),
               "--user", f"{os.getuid()}:{os.getgid()}", "-v", f"{d}:/job", "-v", f"{d / 'named'}:/job/named:ro", "-v", f"{tmp}:/tmp", "-v", f"{MEDIA}:/opt/library_media.py:ro", *words, image, *program, "/job/in.json", f"/job/{name}"]
        try:
            return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=most)
        except subprocess.TimeoutExpired:
            self.kill(d.name)
            return subprocess.CompletedProcess(cmd, 124, "", "the file took too long")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def kill(self, id: str):
        subprocess.run([*self.docker, "rm", "-f", f"raea-library-{id}"], capture_output=True)

    def sweep(self):
        for d in self.dir.iterdir():
            try:
                if time.time() - (d / "out.json").stat().st_mtime > KEEP_S:
                    shutil.rmtree(d, ignore_errors=True)
            except OSError:
                pass
        self.originals.sweep()
