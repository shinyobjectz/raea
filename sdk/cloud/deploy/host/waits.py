"""How long work waited for its place on this server, and whether the workspace is due another one (map.md, "When a second
server is due"). Kept here for everyone who asks: the platform's staff page and drift both read it from /v1/health.

    load.ndjson     {at, id, kind, waited} as a job starts or is given up on, {at, id, took} as it ends; 30 days

Kinds: a farm job's command (render, still ...), proxy, index, and agent: a project that found every place taken."""
from __future__ import annotations

import json
import math
import threading
import time
from pathlib import Path

KEEP_DAYS, WEEK = 30, 7
LONG_S, LONG_DAYS = 600, 3  # due: people's work waited longer than this on this many of the last seven days
PEOPLE = ("agent", "render")  # what a person waits for; a library file is made while nobody does


def day(at: float) -> str:
    return time.strftime("%Y-%m-%d", time.gmtime(at))


class Waits:
    def __init__(self, root: Path, now=time.time):
        self.file, self.now, self.lock = root / "load.ndjson", now, threading.Lock()
        self.rows = []
        for x in self.file.read_text().splitlines() if self.file.exists() else []:
            try:
                self.rows.append(json.loads(x))
            except ValueError:  # cut off as it was written
                print(f"raea host: load.ndjson: {x[:80]!r} isn't a row", flush=True)
        old = len(self.rows)
        self.rows = [r for r in self.rows if r["at"] > now() - KEEP_DAYS * 86400]
        if len(self.rows) < old:
            new = self.file.with_suffix(".new")
            new.write_text("".join(json.dumps(r) + "\n" for r in self.rows))
            new.replace(self.file)

    def add(self, **row):
        row = {"at": round(self.now()), **row}
        with self.lock:
            self.rows.append(row)
            with open(self.file, "a") as f:
                f.write(json.dumps(row) + "\n")

    def began(self, id: str, kind: str, waited: float):
        self.add(id=id, kind=kind, waited=round(max(0.0, waited), 1))

    def ended(self, id: str, took: float):
        self.add(id=id, took=round(took, 1))

    def week(self) -> dict:
        """{due, days: {DAY: {KIND: {n, typical_s, slow_s, longest_s}}}} over the last seven days"""
        since = {day(self.now() - k * 86400) for k in range(WEEK)}
        by: dict[str, dict[str, list]] = {}
        with self.lock:
            rows = [r for r in self.rows if "waited" in r and day(r["at"]) in since]
        for r in rows:
            by.setdefault(day(r["at"]), {}).setdefault(r["kind"], []).append(r["waited"])
        days = {}
        for d, kinds in sorted(by.items()):
            days[d] = {}
            for kind, w in sorted(kinds.items()):
                w.sort()
                days[d][kind] = {"n": len(w), "typical_s": w[math.ceil(len(w) * 0.5) - 1], "slow_s": w[math.ceil(len(w) * 0.95) - 1], "longest_s": w[-1]}
        long = [d for d, kinds in days.items() if any(kinds.get(k, {}).get("longest_s", 0) > LONG_S for k in PEOPLE)]
        return {"due": len(long) >= LONG_DAYS, "days": days}
