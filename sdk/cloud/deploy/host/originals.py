"""A library file's original, on this server once: its proxy, its index, its frame and every render of it read the one
copy in blobs/ (jobs.Blobs), which came over the network once and is held under its own hash.

    originals/KEY     the hash of what KEY names; KEY is the file and its version as the platform names it, else its link's hash"""
from __future__ import annotations

import hashlib
import os
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import farm_media
from jobs import Blobs, hexes, put

WINDOW_S, LEAST = 30.0, 1 << 20  # slower than this and the connection is dropped for a new one, but never the last try


class Gone(Exception):
    """the file's own address wouldn't give it, and the status it gave"""

    def __init__(self, status: int | None, why: str):
        super().__init__(f"couldn't fetch the file: {status or why}")
        self.status = status


class Slow(OSError):
    pass


class TooLarge(Exception):
    pass


def get(url: str, dest: Path, limit: int | None, patient: bool) -> str:
    """the file at `url` into `dest`: its SHA-256"""
    h, n, since, then = hashlib.sha256(), 0, 0, time.monotonic()
    with urllib.request.urlopen(urllib.request.Request(url, headers=farm_media.AGENT), timeout=60) as r, open(dest, "wb") as f:
        size = r.headers.get("content-length")
        while piece := r.read1(4 << 20):
            h.update(piece)
            f.write(piece)
            n += len(piece)
            if limit and n > limit:
                raise TooLarge(f"the file is over {limit >> 30} GB")
            if time.monotonic() - then > WINDOW_S:
                if n - since < LEAST and not patient:
                    raise Slow(f"{n - since} bytes in {WINDOW_S:.0f} s")
                since, then = n, time.monotonic()
    if size is not None and int(size) != n:
        raise OSError(f"cut off at {n} of {size} bytes")
    return h.hexdigest()


class Originals:
    def __init__(self, root: Path, blobs: Blobs):
        self.dir, self.blobs = root / "originals", blobs
        self.dir.mkdir(parents=True, exist_ok=True)
        self.lock, self.locks = threading.Lock(), {}

    def held(self, key: str) -> str | None:
        p = self.dir / key
        oid = p.read_text() if p.exists() else ""
        blob = self.blobs.dir / oid
        if not hexes(oid, 64) or not blob.exists():
            return None
        os.utime(blob)  # used now: let go last
        return oid

    def bring(self, url: str, key: str | None = None, limit: int | None = None) -> str:
        """the hash its original is held under in blobs/. One already here is still asked for at its link, a byte of it: what
        is cached opens nothing the workspace can no longer open"""
        key = key if key and hexes(key, 64) else hashlib.sha256(url.encode()).hexdigest()
        with self.lock:
            one = self.locks.setdefault(key, threading.Lock())
        with one:
            try:
                if oid := self.held(key):
                    farm_media.probe(url, None)
                    print(f"raea host: original {key[:12]} is here", flush=True)
                    return oid
                tmp = self.blobs.dir / f"{key}.part-{uuid.uuid4().hex}"
                try:
                    t = time.monotonic()
                    try:
                        oid = get(url, tmp, limit, False)
                    except urllib.error.HTTPError:
                        raise
                    except OSError as e:
                        print(f"raea host: original {key[:12]} asked for again: {e!r}", flush=True)
                        oid = get(url, tmp, limit, True)
                    n = tmp.stat().st_size
                    os.replace(tmp, self.blobs.dir / oid)
                    put(self.dir / key, oid)
                    print(f"raea host: original {key[:12]} fetched, {n / 1e6:.1f} MB in {time.monotonic() - t:.1f} s", flush=True)
                    return oid
                finally:
                    tmp.unlink(missing_ok=True)
            except urllib.error.HTTPError as e:
                raise Gone(e.code, "") from e
            except OSError as e:
                raise Gone(None, repr(e)[:200]) from e

    def sweep(self):
        """the names of what the cache let go"""
        for p in self.dir.iterdir():
            if self.lock.acquire(blocking=False):
                try:
                    if hexes(p.name, 64) and not (self.blobs.dir / p.read_text()).exists():
                        p.unlink(missing_ok=True)
                        self.locks.pop(p.name, None)
                finally:
                    self.lock.release()
