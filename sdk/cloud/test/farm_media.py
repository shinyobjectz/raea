# The farm's media by hash (deploy/host/farm_media.py) against a local HTTP server standing in for R2's signed URLs:
# python3 test/farm_media.py from sdk/cloud. Checked: a job's inputs come by hash into the cache once (a second job
# fetches nothing, but its URL must still open the file), a wrong hash and a path out of the job are refused, its media outputs are found by type and size
# and PUT to their URLs, and outputs meant for outside the project aren't.

import hashlib
import http.server
import json
import os
import sys
import tempfile
import threading

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "deploy", "host"))
import farm_media as fm  # noqa: E402

ok = lambda m: print(f"ok {m}")
r2 = tempfile.mkdtemp()
hits = {"GET": 0, "PUT": 0, "bytes": 0}


class R2(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        hits["GET"] += 1
        p = os.path.join(r2, self.path.strip("/"))
        if not os.path.exists(p):
            self.send_response(404)
            self.end_headers()
            return
        body = open(p, "rb").read()
        if self.headers.get("range") == "bytes=0-0":
            self.send_response(206)
            body = body[:1]
        else:
            self.send_response(200)
        self.end_headers()
        hits["bytes"] += len(body)
        self.wfile.write(body)

    def do_PUT(self):
        hits["PUT"] += 1
        if self.headers.get("x-signed") != "yes":
            self.send_response(403)
            self.end_headers()
            return
        n = int(self.headers["content-length"])
        open(os.path.join(r2, self.path.strip("/")), "wb").write(self.rfile.read(n))
        self.send_response(200)
        self.end_headers()


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), R2)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_address[1]}"

take = os.urandom(300_000)
oid = hashlib.sha256(take).hexdigest()
open(os.path.join(r2, oid), "wb").write(take)
cache = tempfile.mkdtemp()


def job(objects):
    work = tempfile.mkdtemp()
    with open(os.path.join(work, fm.MANIFEST), "w") as f:
        json.dump({"objects": objects}, f)
    return work


obj = {"path": "footage/take.mov", "oid": oid, "size": len(take), "href": f"{base}/{oid}", "header": {}}

# footage the agent VM sent the farm itself (PUT /v1/blobs, no href): used from the cache as a link, never fetched
sent = b"interview " * 5000
soid = hashlib.sha256(sent).hexdigest()
open(os.path.join(cache, soid), "wb").write(sent)
ws = job([{"path": "media/int1.MOV", "oid": soid, "size": len(sent)}])
gets = hits["GET"]
ss = fm.fetch(ws, cache, log=lambda _: None)
assert open(os.path.join(ws, "media/int1.MOV"), "rb").read() == sent and os.path.islink(os.path.join(ws, "media/int1.MOV"))
# followed to the end, the link is a file with the take's own name: a bundler resolves it, and a composition that knows
# its takes by name (Framed's faces) still finds this one
real = os.path.realpath(os.path.join(ws, "media/int1.MOV"))
assert os.path.basename(real) == "int1.MOV" and os.path.samefile(real, os.path.join(cache, soid)), real
assert ss == {"objects": 1, "fetched": 0, "cached": len(sent)} and hits["GET"] == gets, ss
# a job's own folder (JOB/work): its takes' names in JOB/named, made there, not in the cache's folder of them, whose
# folder for each take was read again from the volume after every reload (12-08, round 82: 52 takes, 13 s)
jw = os.path.join(tempfile.mkdtemp(), "work")
os.makedirs(jw)
with open(os.path.join(jw, fm.MANIFEST), "w") as f:
    json.dump({"objects": [{"path": "media/int1.MOV", "oid": soid, "size": len(sent)}, {"path": "b/int1.MOV", "oid": soid, "size": len(sent)}]}, f)
fm.fetch(jw, cache, log=lambda _: None)
for rel in ("media/int1.MOV", "b/int1.MOV"):
    real = os.path.realpath(os.path.join(jw, rel))
    assert real == os.path.realpath(os.path.join(os.path.dirname(jw), "named", soid, "int1.MOV")), real
    assert os.path.samefile(real, os.path.join(cache, soid)) and open(real, "rb").read() == sent
print("ok a job's takes are named in its own folder (JOB/named/OID/NAME), the same file as the cache's, twice over")
try:
    fm.fetch(job([{"path": "media/gone.MOV", "oid": "ab" * 32, "size": 10}]), cache, log=lambda _: None)
    raise AssertionError("footage never sent was used")
except ValueError as e:
    assert "never sent" in str(e)
ok("footage the agent VM sent the farm itself comes from the cache as a link that ends at its own name, and footage it never sent is refused")

w1 = job([obj])
s1 = fm.fetch(w1, cache, log=lambda _: None)
assert open(os.path.join(w1, "footage/take.mov"), "rb").read() == take
assert not os.path.exists(os.path.join(w1, fm.MANIFEST))
assert s1 == {"objects": 1, "fetched": len(take), "cached": 0}, s1
w2 = job([obj])
before = hits["bytes"]
s2 = fm.fetch(w2, cache, log=lambda _: None)
assert hits["bytes"] == before + 1 and s2["cached"] == len(take) and s2["fetched"] == 0, (s2, hits)
assert open(os.path.join(w2, "footage/take.mov"), "rb").read() == take
ok("a job's input came from R2 by hash into the cache; the next job's came from the cache (R2 sent it 1 byte, its URL checked)")

# ten jobs at once wanting the same take: it's fetched once, each job has it, and each job's own link is still asked
import threading
c9, asked, came = tempfile.mkdtemp(), [], []
def slowly(href, header, dest, limit=None):
    came.append(href)
    threading.Event().wait(0.2)
    open(dest, "wb").write(take)
ws9 = [job([obj]) for _ in range(10)]
ts = [threading.Thread(target=fm.fetch, args=(w, c9), kwargs={"log": lambda _: None, "download": slowly, "check": lambda *a: asked.append(a)}) for w in ws9]
[t.start() for t in ts]
[t.join() for t in ts]
assert len(came) == 1 and len(asked) == 9, (len(came), len(asked))
assert all(open(os.path.join(w, "footage/take.mov"), "rb").read() == take for w in ws9) and not [n for n in os.listdir(c9) if ".part-" in n]
ok("ten jobs asked for at once fetch a take once")

# a job that names a cached hash with a URL that doesn't open (another account's file, a made-up link) gets nothing
try:
    fm.fetch(job([dict(obj, href=f"{base}/not-signed-for-you")]), cache, log=lambda _: None)
    raise SystemExit("FAIL a cached file went to a job whose URL doesn't open it")
except Exception as e:
    assert "404" in str(e), e
ok("a cached file goes only to a job whose own signed URL opens it")

# a job's cached files have their links checked at once, not one after another (12-08, round 75: 37 takes, 33 s)
import time as _t
many = [dict(obj, path=f"footage/take{i}.mov") for i in range(12)]
slow = lambda href, header: _t.sleep(0.3)
t0 = _t.time()
fm.fetch(job(many), cache, log=lambda _: None, check=slow)
assert _t.time() - t0 < 1.5, _t.time() - t0
ok("12 cached files' links are checked at once: 0.3 s each, the job's media under 1.5 s")

bad = dict(obj, oid="0" * 64)
try:
    fm.fetch(job([bad]), tempfile.mkdtemp(), log=lambda _: None)
    raise SystemExit("FAIL a file with the wrong hash was taken")
except ValueError:
    pass
try:
    fm.fetch(job([dict(obj, path="../escape.mov")]), cache, log=lambda _: None)
    raise SystemExit("FAIL a path out of the job was taken")
except ValueError:
    pass
ok("a file that isn't its hash, and a path out of the job, are refused")

# a library original whose size raea cloud doesn't know (size 0, its link given): fetched and kept by its hash alone,
# then held for the next job; a size-0 entry with no link is never held
c0 = tempfile.mkdtemp()
z = dict(obj, size=0)
w3 = job([z])
s3 = fm.fetch(w3, c0, log=lambda _: None)
assert open(os.path.join(w3, "footage/take.mov"), "rb").read() == take and s3["fetched"] == len(take), s3
s4 = fm.fetch(job([z]), c0, log=lambda _: None)
assert s4["fetched"] == 0 and s4["cached"] == len(take), s4
try:
    fm.fetch(job([dict(z, oid="0" * 64)]), tempfile.mkdtemp(), log=lambda _: None)
    raise SystemExit("FAIL a size-0 original with the wrong hash was taken")
except ValueError:
    pass
try:
    fm.fetch(job([{"path": "footage/take.mov", "oid": oid, "size": 0}]), c0, log=lambda _: None)
    raise SystemExit("FAIL a size-0 entry with no link was held")
except ValueError as e:
    assert "never sent" in str(e)
ok("an original of unknown size is fetched and held by its hash, a wrong one refused, and none held without its link")

out = tempfile.mkdtemp()
os.makedirs(os.path.join(out, "out"))
render = os.urandom(200_000)
open(os.path.join(out, "out/edit.mp4"), "wb").write(render)
open(os.path.join(out, "out/notes.json"), "w").write("{}")
os.makedirs(os.path.join(out, ".raea-cloud-out"))
open(os.path.join(out, ".raea-cloud-out/0-x.mp4"), "wb").write(render)
found = fm.outputs(out, ["out/edit.mp4", "out/notes.json", ".raea-cloud-out/0-x.mp4"])
assert [o["path"] for o in found] == ["out/edit.mp4"] and found[0]["oid"] == hashlib.sha256(render).hexdigest(), found
ok("the job's media outputs are its video, not its small JSON, nor a file meant for outside the project")

send = [dict(found[0], href=f"{base}/{found[0]['oid']}", header={"x-signed": "yes"}), {"path": "out/kept.wav", "oid": "1" * 64, "size": 1}]
u = fm.upload(out, send, log=lambda _: None)
assert u == {"uploaded": 1, "bytes": len(render)}, u
assert open(os.path.join(r2, found[0]["oid"]), "rb").read() == render
ok("the render went to its signed URL in R2; an object R2 already has (no href) wasn't sent")
w = tempfile.mkdtemp()
blob = os.path.join(w, "blob")
open(blob, "wb").write(b"old still")
os.makedirs(os.path.join(w, "review/s2"))
os.makedirs(os.path.join(w, "footage"))
for rel in ("review/frame-00000.png", "review/s2/frame-00001.png", "footage/take.mp4", "out/cut.mp4"):
    os.makedirs(os.path.dirname(os.path.join(w, rel)), exist_ok=True)
    os.symlink(blob, os.path.join(w, rel))
open(os.path.join(w, "review/notes.txt"), "w").write("mine")
n = fm.unlink_written(w, ["render", "edit.tsx", "--at", "0,1", "-o", "review", "--manifest", "out/cut.json"], log=lambda _: None)
assert n == 2, n
assert not os.path.lexists(os.path.join(w, "review/frame-00000.png")) and not os.path.lexists(os.path.join(w, "review/s2/frame-00001.png"))
assert os.path.islink(os.path.join(w, "footage/take.mp4")) and os.path.islink(os.path.join(w, "out/cut.mp4")), "a link the command only reads stays"
assert open(os.path.join(w, "review/notes.txt")).read() == "mine" and open(blob, "rb").read() == b"old still"
assert fm.unlink_written(w, ["render", "edit.tsx", "-o", "out/cut.mp4"], log=lambda _: None) == 1 and not os.path.lexists(os.path.join(w, "out/cut.mp4"))
assert fm.unlink_written(w, ["render", "edit.tsx", "-o", "../elsewhere"], log=lambda _: None) == 0
ok("links into the cache where the command writes (its -o folder or file) are taken out first; those it only reads stay, and the cache's blob is untouched")
srv.shutdown()
