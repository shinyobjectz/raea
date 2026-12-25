"""A workspace's library on its own server (deploy/host/library.py) with real ffmpeg: a stand-in for Docker that runs the
program here, one for raea cloud that takes the proxy in parts, and a clip made on the spot."""
import hashlib
import http.server
import json
import os
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

CLOUD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CLOUD / "deploy" / "host"))
import library as host

tmp = Path(tempfile.mkdtemp())
fake = tmp / "docker"
fake.write_text(f"""#!{sys.executable}
import os, sys
a = sys.argv[1:]
if a[0] == "rm": raise SystemExit
if "raea-search" in a: open({str(tmp / 'search')!r}, "w").write(" ".join(a) + " PASS=" + os.environ["RAEA_INGEST_TOKEN"]); raise SystemExit
job = a[a.index("-v") + 1].split(":")[0]
open({str(tmp / 'ran')!r}, "a").write(" ".join(a) + " PASS=" + os.environ.get("RAEA_LIBRARY_WORDS_PASS", "") + chr(10))
at = [i for i, x in enumerate(a) if x.startswith("raea-")][-1]
said = open(job + "/in.json").read()
assert '"url"' not in said, said  # no job is given the file's own link
open(job + "/in.host.json", "w").write(said.replace("/job/", job + "/"))
cmd = [x.replace("/job/in.json", "/job/in.host.json").replace("/job/", job + "/").replace("/opt/library_media.py", {str(host.MEDIA)!r}) for x in a[at + 1:]]
if cmd[0] == "node":
    if os.path.exists({str(tmp / 'crash')!r}): raise SystemExit(137)
    if os.path.exists({str(tmp / 'once')!r}): os.remove({str(tmp / 'once')!r}); raise SystemExit(1)
    open(cmd[-1], "w").write('{{"fragment": {{"rows": 1}}, "posters": {{}}}}'); raise SystemExit
os.execv(sys.executable, [sys.executable, *cmd[1:]])
""")
fake.chmod(fake.stat().st_mode | stat.S_IXUSR)

clip = tmp / "clip.mp4"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30", "-f", "lavfi", "-i", "sine=440", "-t", "3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", clip], check=True)
kept, parts, fetched = {}, [], []


class Cloud(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def say(self, code, body, kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("content-type", kind); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path != "/healthz": fetched.append((self.path, self.headers.get("range")))
        if self.path == "/slow.mp4" and len(fetched) == 1:
            self.send_response(200); self.send_header("content-length", "9999999"); self.end_headers(); self.wfile.write(b"x"); self.wfile.flush(); threading.Event().wait(0.6)
            self.wfile.write(b"x"); return
        self.say(200, clip.read_bytes(), "video/mp4") if self.path.split("?")[0] in ("/clip.mp4", "/slow.mp4") else self.say(404, {})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])) or b"{}")
        if self.path == "/v1/embed":
            return self.say(200, {"vectors": body["texts"]}) if self.headers["authorization"] == f"Bearer {lib.pass_}" else self.say(401, {})
        name = self.path.split("/")[-1].split("?")[0]
        if "step=begin" in self.path:
            return self.say(200, {"have": True} if name in kept else {"upload": "u1"})
        assert [p["n"] for p in body["parts"]] == list(range(1, len(parts) + 1)) and "exp=1&sig=x" in self.path
        kept[name] = b"".join(parts)
        self.say(200, {"id": name})

    def do_PUT(self):
        parts.append(self.rfile.read(int(self.headers["content-length"])))
        self.say(200, {"n": len(parts)})


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Cloud)
threading.Thread(target=server.serve_forever, daemon=True).start()
at = f"http://127.0.0.1:{server.server_port}"


def until(lib, id):
    end = time.monotonic() + 60
    while (got := lib.answer(id))["state"] == "running" and time.monotonic() < end:
        threading.Event().wait(0.05)
    return got


lib = host.Library(tmp / "farm", [str(fake)])
lib.start()
ask = {"url": f"{at}/clip.mp4", "put": f"{at}/u/ws/", "ticket": "exp=1&sig=x"}
got = until(lib, id := lib.add("proxy", ask))
sha = hashlib.sha256(clip.read_bytes()).hexdigest()
assert (got["state"], got["sha256"], got["proxy"], got["width"], got["height"]) == ("done", sha, f"file-{sha[:24]}", 540, 960), got
(tmp / "proxy.mp4").write_bytes(kept[got["proxy"]])
info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-show_entries", "stream=codec_name,nb_read_frames:format_tags=comment", "-of", "json", tmp / "proxy.mp4"], capture_output=True, text=True).stdout)
assert info["streams"][0]["nb_read_frames"] == "90" and info["format"]["tags"]["comment"] == "raea-light-copy", info
assert not (lib.dir / id / "in.json").exists() and not (lib.dir / id / "tmp").exists()  # its links and the take are gone
assert until(lib, lib.add("proxy", ask))["kept"] is True and len(kept) == 1  # the same footage is made once
gone = until(lib, lib.add("proxy", {**ask, "url": f"{at}/no.mp4"}))
assert (gone["state"], gone["fetched"]) == ("failed", 404)

jpg, no = lib.frame({"url": f"{at}/clip.mp4", "at": 0.5})
assert jpg[:2] == b"\xff\xd8" and not no
assert lib.frame({"url": f"{at}/no.mp4", "at": 0.5})[1]["status"] == 502
assert not list(lib.dir.glob("frame-*"))

# an index job has the words pass and no other job does; a container that dies is a failure said, not a job lost
os.environ["RAEA_LIBRARY_WORDS_PASS"] = "pass"
assert until(lib, lib.add("index", {"url": f"{at}/clip.mp4", "name": "a", "kind": "video"})) == {"state": "done", "fragment": {"rows": 1}, "posters": {}}
ran = (tmp / "ran").read_text().splitlines()
assert ran[-1].endswith("PASS=pass") and "-e RAEA_LIBRARY_WORDS_PASS" in ran[-1] and " pass " not in ran[-1] and "RAEA_LIBRARY_WORDS_PASS" not in ran[0], ran
assert all("--cpu-shares=128" in r and "--read-only" in r and "--cap-drop=ALL" in r for r in ran)
(tmp / "crash").touch()
assert "stopped (137)" in until(lib, lib.add("index", {"url": f"{at}/clip.mp4", "name": "a", "kind": "video"}))["error"]
(tmp / "crash").unlink()
(tmp / "once").touch()  # Node's fetch crashed: run again
assert until(lib, lib.add("index", {"url": f"{at}/clip.mp4", "name": "a", "kind": "video"}))["state"] == "done"

# one file, one download: asked for at once for its proxy and its index, by links of their own, then for a render
import farm_media
fetched.clear()
key = hashlib.sha256(b"the file, version 3").hexdigest()
two = [lib.add("proxy", {**ask, "url": f"{at}/clip.mp4?a", "key": key}), lib.add("index", {"url": f"{at}/clip.mp4?b", "name": "../My take.mov", "kind": "video", "key": key})]
assert [until(lib, x)["state"] for x in two] == ["done", "done"]
assert sorted(r for _, r in fetched if r) == ["bytes=0-0"] and len(fetched) == 2, fetched  # the second link is asked for one byte
work = tmp / "render/work"; work.mkdir(parents=True)
(work / farm_media.MANIFEST).write_text(json.dumps({"objects": [{"path": "take.mov", "oid": sha, "size": 0, "href": f"{at}/clip.mp4?c"}]}))
assert farm_media.fetch(str(work), str(lib.blobs.dir))["fetched"] == 0 and fetched[-1] == ("/clip.mp4?c", "bytes=0-0")
assert (work / "take.mov").read_bytes() == clip.read_bytes()
assert "/job/named:ro" in (tmp / "ran").read_text().splitlines()[-1] and not list(lib.dir.glob("*/named"))
# a link that no longer opens it is refused though it's here, and a new version is another file
assert until(lib, lib.add("proxy", {**ask, "url": f"{at}/no.mp4", "key": key}))["fetched"] == 404
# let go by the cache, it's fetched again
import shutil
shutil.rmtree(work.parent)
lib.blobs.trim(0); lib.originals.sweep()
assert not list(lib.originals.dir.iterdir())
fetched.clear()
assert until(lib, lib.add("proxy", {**ask, "key": key}))["state"] == "done" and fetched == [("/clip.mp4", None)]
# a trickle is dropped for a new connection
import originals
originals.WINDOW_S = 0.3
fetched.clear()
assert lib.originals.bring(f"{at}/slow.mp4") == sha and len(fetched) == 2
jpg, no = lib.frame({"url": f"{at}/clip.mp4?big", "at": 0.5})
assert jpg[:2] == b"\xff\xd8"
host.FRAME_MOST = 1000
assert lib.frame({"url": f"{at}/clip.mp4?bigger"})[1]["status"] == 413
assert not list(lib.blobs.dir.glob("*.part-*"))

# search words: one server kept up, on this machine only, its pass not on the command line
host.SEARCH_PORT = server.server_port
said = (tmp / "search").read_text()
assert "--restart=unless-stopped" in said and " 127.0.0.1:" in said and said.count(lib.pass_) == 1 and said.endswith(f"PASS={lib.pass_}"), said
assert lib.embed(["a dog"]) == (200, b'{"vectors": ["a dog"]}')
host.SEARCH_PORT = 1
assert lib.embed(["a dog"])[0] == 503

# asked for before a restart: run after it, and given up on when it was cut off twice; an id it never had has failed
later = host.Library(tmp / "later", [str(fake)])
a, b = later.add("index", {"url": f"{at}/clip.mp4", "name": "a", "kind": "doc"}), later.add("index", {"url": f"{at}/clip.mp4", "name": "b", "kind": "doc"})
host.put(later.dir / b / "job.json", {"kind": "index", "tries": 2})
again = host.Library(tmp / "later", [str(fake)])
again.start()
assert until(again, a)["state"] == "done" and "cut off" in until(again, b)["error"]
for bad in ("fc-01ABC", "../later", "00000000-0000-4000-8000-000000000000"):
    assert again.answer(bad)["state"] == "failed"
assert again.waits.week()["days"].popitem()[1]["index"]["n"] == 1  # the one that ran; its restart counts no second wait
print("host-library: ok")
