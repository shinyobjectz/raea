"""The host farm (deploy/host) on a laptop: a stand-in for Docker, real folders, no network but this machine's."""
import hashlib
import http.server
import io
import json
import os
import stat
import sys
import tarfile
import tempfile
import threading
import time
import uuid
from pathlib import Path

CLOUD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CLOUD / "deploy" / "host"))
os.environ.setdefault("RAEA_HOST_FREE_GB", "0")  # the laptop's disk is not what is tested
import jobs as host

tmp = Path(tempfile.mkdtemp())
# `docker run ... raea-host:1 raea ARGS` does what ARGS says in the job's folder; `docker rm -f NAME` stops it
fake = tmp / "docker"
fake.write_text(f"""#!{sys.executable}
import os, signal, sys, time
from pathlib import Path
a, pids = sys.argv[1:], Path({str(tmp)!r}) / "pids"
pids.mkdir(exist_ok=True)
if a[0] == "rm":
    p = pids / a[2]
    if p.exists():
        try: os.kill(int(p.read_text()), signal.SIGKILL)
        except ProcessLookupError: pass
    raise SystemExit
(pids / a[a.index("--name") + 1]).write_text(str(os.getpid()))
os.chdir(a[a.index("-w") + 1])
raea = a[a.index("raea-host:1") + 2:]
print("drawing", flush=True)
if raea[0] == "check-source":
    Path("floor.json").write_text('{{"findings": [{{"id": "x"}}]}}'); raise SystemExit
if "hang" in raea: time.sleep(60)
if "fail" in raea: print("no such font", file=sys.stderr); raise SystemExit(3)
Path("out").mkdir(exist_ok=True)
Path(raea[raea.index("-o") + 1]).write_bytes(b"cut of " + Path("take.mp4").read_bytes() if Path("take.mp4").exists() else b"cut")
if "--manifest" in raea: Path(raea[raea.index("--manifest") + 1]).write_text("{{}}")
""")
fake.chmod(fake.stat().st_mode | stat.S_IXUSR)


def farm(name, start=True):
    root = tmp / name
    for i, b in enumerate(("aaaaaaaaaa", "bbbbbbbbbb")):
        d = root / "builds" / b
        if not d.exists():
            d.mkdir(parents=True)
            (d / "VERSION").write_text(f"0.2.0-main.{b}\n")
            (d / "bin").mkdir()
            (d / "bin/raea").write_bytes(b"raea")
            os.utime(d, (i + 1, i + 1))
    f = host.Jobs(root, [str(fake)])
    if start:
        f.start()
    return f


def send(f, args, files, media=False, build=None):
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode="w") as t:
        for n, data in files.items():
            i = tarfile.TarInfo(n)
            i.size = len(data)
            t.addfile(i, io.BytesIO(data))
    id = str(uuid.uuid4())
    f.incoming(id).write_bytes(b.getvalue())
    return f.add(id, args, media, hashlib.sha256(json.dumps(args).encode() + b.getvalue()).hexdigest(), build)


def until(ready, what):
    for _ in range(200):
        if got := ready():
            return got
        time.sleep(0.05)
    raise AssertionError(what)


def ended(f, id):
    return until(lambda: (j := f.get(id)) and j.exit is not None and j, "never ended")


CUT = ["render", "edit.tsx", "-o", "out/cut.mp4", "--manifest", "out/cut.render.json"]

# a cut: its files listed, its floor measured beside its end, the newest build unless the agent VM names one held here
f = farm("a")
j = ended(f, send(f, CUT, {"edit.tsx": b"x"}))
assert j.exit == 0, j.log()
changed = (j.dir / "changed.txt").read_text().split()
assert sorted(changed) == ["out/cut.floor-call", "out/cut.mp4", "out/cut.render.json"], changed
call = (j.work / "out/cut.floor-call").read_text()
assert until(lambda: f.floor(call), "no floor") == {"raea": "0.2.0-main.bbbbbbbbbb", "findings": [{"id": "x"}]}
assert f.floor("0" * 32) is None and f.floor("../../etc") is None and f.get("../a") is None
assert j.meta["build"] == "bbbbbbbbbb"
assert ended(f, send(f, CUT, {"edit.tsx": b"y"}, build="a" * 10 + "0" * 30)).meta["build"] == "aaaaaaaaaa"

# a failed render says why and exits as raea did
j = ended(f, send(f, ["render", "fail"], {"edit.tsx": b"x"}))
assert j.exit == 3 and {"err": "no such font\n"} in j.log()

# the same bytes sent twice are one job, kept until both have dropped it
one, two = send(f, CUT, {"edit.tsx": b"twice"}), send(f, CUT, {"edit.tsx": b"twice"})
assert one == two
ended(f, one)
f.drop(one)
assert f.get(one)
f.drop(one)
assert not f.get(one)

# sent again just as it starts: the worker's older copy of its record doesn't lose the second agent VM
f2 = farm("twice", False)
one = send(f2, CUT, {"edit.tsx": b"race"})
older = f2.get(one)
send(f2, CUT, {"edit.tsx": b"race"})
f2.one(older)
assert (f2.get(one).meta["refs"], f2.get(one).meta["tries"]) == (2, 1)

# cancelled while it draws: stopped, its folder gone, the next job goes on
id = send(f, ["render", "hang"], {"edit.tsx": b"x"})
until(lambda: {"out": "drawing\n"} in f.get(id).log(), "never drew")
f.drop(id)
until(lambda: not (f.dir / id).exists(), "a cancelled job stayed")
assert ended(f, send(f, CUT, {"edit.tsx": b"after"})).exit == 0

# nobody follows it any more (its agent was stopped, or its machine): stopped too, drawing or waiting; one followed goes on
alone, host.ALONE_S = host.ALONE_S, 1.0
f3 = farm("alone")
left = [send(f3, ["render", "hang"], {"edit.tsx": b"%d" % i}) for i in range(host.AT_ONCE + 1)]
kept = left.pop(0)
until(lambda: f3.followed.update({kept: time.time()}) or not any((f3.dir / id).exists() for id in left), "jobs nobody follows stayed")
assert f3.get(kept) and kept in f3.running
f3.drop(kept)
host.ALONE_S = alone

# media by hash: from its link, checked, the cache reused; a wrong file fails the job and never enters the cache
good, asked = b"take one" * 1000, []


class R2(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        asked.append(self.path)
        if self.path == "/slow" and asked.count("/slow") == 1:
            time.sleep(3)
            return  # the one cut off never gets its take: a server that restarted isn't there to
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"another file" if self.path == "/bad" else good)

    def do_PUT(self):
        asked.append(self.rfile.read(int(self.headers["content-length"])))
        self.send_response(200)
        self.end_headers()

    def log_message(self, *a):
        pass


r2 = http.server.ThreadingHTTPServer(("127.0.0.1", 0), R2)
threading.Thread(target=r2.serve_forever, daemon=True).start()
url, oid = f"http://127.0.0.1:{r2.server_port}", hashlib.sha256(good).hexdigest()


def listed(p, o=oid):
    return {"edit.tsx": p.encode(), ".raea-cloud-media.json": json.dumps({"objects": [{"path": "take.mp4", "oid": o, "size": len(good), "href": url + p}]}).encode()}


j = ended(f, send(f, CUT, listed("/ok"), media=True))
assert j.exit == 0 and (f.blobs.dir / oid).read_bytes() == good, j.log()
made = j.read("media.json")
assert [m["path"] for m in made] == ["out/cut.mp4"] and "out/cut.mp4" not in (j.dir / "changed.txt").read_text()
assert j.send([{**made[0], "href": url + "/put"}])["uploaded"] == 1 and asked[-1] == b"cut of " + good
for bad in ({"path": "edit.tsx", "href": url}, {"path": "../job.json", "href": url}):
    try:
        j.send([bad])
    except ValueError:
        continue
    raise SystemExit("sent " + bad["path"])
assert not (j.dir / "objects.json").exists(), "signed links kept"
j = ended(f, send(f, CUT, listed("/bad", hashlib.sha256(b"never").hexdigest())))
assert j.exit == 1 and len(list(f.blobs.dir.iterdir())) == 1

# the cache: a blob a job names stays, the rest go
f.blobs.trim(0)
assert f.blobs.has(oid, len(good))
for d in list(f.dir.iterdir()):
    f.forget(d.name)
assert f.blobs.trim(0) == 1 and not f.blobs.has(oid, len(good))

# a restart: a queued job runs, one cut off mid-download runs again with its media, twice at most
g = farm("b", start=False)
queued, halfway, worn = send(g, CUT, listed("/ok")), send(g, CUT, listed("/slow")), send(g, CUT, {"edit.tsx": b"worn"})
h, w = g.get(halfway), g.get(worn)
h.meta["tries"], w.meta["tries"] = 1, 2
h.save(), w.save()


def cut_off():
    try:
        g.media(h)
    except OSError:
        pass  # with its server


cut = threading.Thread(target=cut_off, daemon=True)
cut.start()
until(lambda: "/slow" in asked, "never fetched")
assert not (h.work / host.farm_media.MANIFEST).exists() and (h.dir / "objects.json").exists()
(g.dir / "11111111-1111-1111-1111-111111111111" / "work").mkdir(parents=True)
g2 = farm("b")
assert ended(g2, queued).exit == 0
j = ended(g2, halfway)
assert j.exit == 0 and (j.work / "out/cut.mp4").read_bytes() == b"cut of " + good, j.log()
assert ended(g2, worn).exit == 1 and not (g2.dir / "11111111-1111-1111-1111-111111111111").exists()

# what a job's container is given: its own folder, nothing of this machine's
cmd = f.container("raea-job-x", f.build(), tmp / "w", ["raea"], tmp / "n")
text = " ".join(map(str, cmd))
assert "docker.sock" not in text and "TOKEN" not in text and "--privileged" not in text and "--network raea-jobs" in text
for flag in ("--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory", "--pids-limit=1024"):
    assert flag in cmd, flag

# how long each waited is kept over a restart, one given up on counts too, and a week of long waits is due a second server
kinds = f.waits.week()["days"].popitem()[1]
assert kinds["render"]["n"] >= 5 and any("took" in r for r in f.waits.rows)
assert f3.waits.week()["days"].popitem()[1]["render"]["n"] == host.AT_ONCE + 1
assert len(host.Waits(f.root).rows) == len(f.waits.rows)
now = [1_800_000_000.0]
w = host.Waits(tmp / "b", lambda: now[0])
w.rows.clear()
for n, (kind, waited) in enumerate([("render", 601), ("index", 9000), ("agent", 700), ("render", 600), ("agent", 601)]):
    assert not w.week()["due"], n
    w.began(str(n), kind, waited)
    now[0] += 86400
assert w.week()["due"]  # three days of the five: a library file and exactly ten minutes don't count
w.began("6", "agent", 2)
assert w.week()["days"].popitem()[1]["agent"] == {"n": 1, "typical_s": 2, "slow_s": 2, "longest_s": 2}
w.began("7", "agent", 9)
assert w.week()["days"].popitem()[1]["agent"] == {"n": 2, "typical_s": 2, "slow_s": 9, "longest_s": 9}
now[0] += 5 * 86400
assert not w.week()["due"]
now[0] += 40 * 86400
assert not host.Waits(tmp / "b", lambda: now[0]).rows and not (tmp / "b/load.ndjson").read_text()
print("farm_host: ok")
