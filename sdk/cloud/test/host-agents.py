"""An agent's machine on its workspace's server (deploy/host/agents.py, farm_host.py): started by its first request, one
for a project however many ask, none past the limit, its home kept and brought back. Docker and the door are stand-ins."""
import http.server
import importlib.util
import json
import os
import stat
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["RAEA_HOST_AGENTS"] = "2"
from farm_host import farm, host  # its stand-in builds
import agents as vms

tmp = Path(tempfile.mkdtemp())
fake = tmp / "docker"
fake.write_text(f"""#!{sys.executable}
import os, signal, subprocess, sys, time
from pathlib import Path
a, up = sys.argv[1:], Path({str(tmp)!r}) / "up"
up.mkdir(exist_ok=True)
def running(n):
    try: pid, port = (up / n).read_text().split(); os.kill(int(pid), 0); return int(pid), port
    except (OSError, ValueError): return None
if a[0] == "port":
    r = running(a[1])
    if not r: raise SystemExit(1)
    print("127.0.0.1:" + r[1]); raise SystemExit
if a[0] in ("rm", "stop"):
    if r := running(a[-1]): os.kill(r[0], signal.SIGKILL)
    (up / a[-1]).unlink(missing_ok=True); raise SystemExit
if "--entrypoint" in a:  # as root, in the folder mounted at /d
    d = a[a.index("-v") + 1].rsplit(":", 1)[0]
    raise SystemExit(subprocess.run([a[a.index("--entrypoint") + 1], *a[a.index("raea-agent:1") + 1:]], cwd=d).returncode)
with open(up / "starts", "a") as f: f.write(a[a.index("--name") + 1] + "\\n")
home = a[a.index("-v") + 1].rsplit(":", 1)[0]
p = subprocess.Popen([sys.executable, {str(tmp / 'machine.py')!r}, home], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, text=True, start_new_session=True)
port = p.stdout.readline().strip()
(up / a[a.index("--name") + 1]).write_text(f"{{p.pid}} {{port}}")
""")
fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
(tmp / "machine.py").write_text("""
import http.server, os, sys, json
from pathlib import Path
home = Path(sys.argv[1])
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        n = int(self.headers.get("content-length") or 0); body = self.rfile.read(n).decode()
        if self.path == "/stop": os._exit(0)
        if body: (home / "note").write_text(body); (home / "auth.json").write_text("sign-in")
        said = json.dumps({"path": self.path, "ok": self.headers.get("authorization") == "Bearer " + os.environ["RAEA_CLOUD_TOKEN"], "note": (home / "note").read_text() if (home / "note").exists() else None, "doing": "a render" if (home / "busy").exists() else None, "mine": self.headers.get("x-raea-agent-home"), **({"homes": 1} if self.headers.get("x-raea-homes") else {})}).encode()
        self.send_response(200); self.send_header("content-length", str(len(said))); self.end_headers(); self.wfile.write(said)
    do_PUT = do_POST = do_GET
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); print(s.server_port, flush=True); s.serve_forever()
""")

kept, parts = {}, {}
MINE, OTHER = "a" * 32 + "." + "1" * 64, "b" * 32 + "." + "2" * 64


class Door(http.server.BaseHTTPRequestHandler):
    """door.ts /v1/homes"""
    def log_message(self, *a): pass

    def do(self):
        from urllib.parse import parse_qs, urlsplit
        u = urlsplit(self.path)
        of = u.path.split("/")[-2]
        assert self.headers["x-raea-homes"].startswith(of + ".") and len(of) == 32, self.path
        q, id = {k: v[0] for k, v in parse_qs(u.query).items()}, u.path.split("/")[-1]
        id = id if of == MINE[:32] else f"{of[:1]}/{id}"
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        code, said, sha = 200, b"{}", ""
        if self.command in ("GET", "HEAD"):
            code, said, sha = (200, *kept[id]) if id in kept else (404, b"", "")
        elif self.command == "DELETE":
            kept.pop(id, None)
        elif "start" in q:
            parts[id] = {"sha": q["start"]}
            said = b'{"upload": "u"}'
        elif self.command == "PUT":
            parts[id][int(q["part"])] = body
        else:
            kept[id] = (b"".join(parts[id][n] for n in sorted(k for k in parts[id] if k != "sha")), parts[id]["sha"])
        self.send_response(code)
        self.send_header("content-length", str(len(said)))
        self.send_header("x-raea-sha256", sha)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(said)

    do_GET = do_HEAD = do_PUT = do_POST = do_DELETE = do


door = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Door)
threading.Thread(target=door.serve_forever, daemon=True).start()

from fastapi.testclient import TestClient
spec = importlib.util.spec_from_file_location("served", Path(host.__file__).with_name("farm_host.py"))
served = importlib.util.module_from_spec(spec)
spec.loader.exec_module(served)

token, jobs, memory = "t" * 40, farm("agents"), [50.0]
make = lambda: vms.Agents(jobs.root, jobs, token, f"http://127.0.0.1:{door.server_port}", [str(fake)], lambda: memory[0])
a = make()
web_of = lambda homes=MINE: TestClient(served.app(jobs, token, None, a), headers={"authorization": f"Bearer {token}", "x-raea-homes": homes})
web = web_of()
starts = lambda: (tmp / "up/starts").read_text().split() if (tmp / "up/starts").exists() else []

# started by its first request, once however many ask at the same moment; asked with the machine's own pass
got = []
ts = [threading.Thread(target=lambda: got.append(web.get("/agents/t-one/v1/files?path=a%2Fb", headers={"x-raea-agent-home": "x"}).json())) for _ in range(5)]
[t.start() for t in ts]; [t.join() for t in ts]
assert starts() == ["raea-agent-t-one"] and all(g == {"path": "/v1/files?path=a%2Fb", "ok": True, "note": None, "doing": None, "mine": "x"} for g in got), (starts(), got)
assert web.get("/agents/t-one/x", headers={"authorization": "Bearer no"}).status_code == 401
assert web_of("").get("/agents/t-one/x").status_code == 404 and web_of("x").get("/agents/t-new/x").status_code == 404  # nobody said whose
assert web.get("/agents/..%2Fx/y").status_code == 404 and web.get("/agents/T/y").status_code == 404
web.post("/agents/t-one/note", content="kept")

# the third waits its turn; so does any when memory is short; one already up is answered all the same
assert web.get("/agents/t-two/x").status_code == 200
r = web.get("/agents/t-three/x")
assert (r.status_code, r.json()["detail"]) == (503, "full") and not a.load()["room"]
a.refused["t-three"] -= 700  # and has for a while
memory[0] = 1
assert web.get("/agents/t-one/x").json()["note"] == "kept"

# one long quiet gives its place to one that waits, never one at work, and comes back at its next request
memory[0] = 50
a.asked["t-one"] = a.asked["t-two"] = 0
(a.dir / "t-one/home/busy").touch()
assert a.load()["room"] and web.get("/agents/t-three/x").status_code == 200 and set(a.at) == {"t-one", "t-three"}
# how long it waited is kept, with what the platform says of a project it kept queued; one that found a place waited nothing
assert web.post("/v1/waits", json={"id": "t-far", "waited": 5}).status_code == 200 and web.post("/v1/waits", json={"id": "x"}).status_code == 400
got = web.get("/v1/health").json()["waits"]
assert got["due"] is False and [(k["agent"]["n"], k["agent"]["longest_s"] >= 700) for k in got["days"].values()] == [(2, True)], got
a.asked["t-one"] = a.asked["t-three"] = 0
with a.use("t-three"):  # a socket open to it
    assert web.get("/agents/t-two/x").status_code == 503
assert not any(a.asking.values())
a.asked["t-three"] = 0
assert web.get("/agents/t-two/x").status_code == 200 and set(a.at) == {"t-one", "t-two"}
started = len(starts())
memory[0] = 1

# the farm by a machine's own pass, its routes alone, and by no other's
farm_web = TestClient(served.farm_only(web.app, a, token))
ask = lambda path, given: farm_web.get(path, headers={"authorization": f"Bearer {given}"}).status_code
assert ask("/v1/health", a.pass_("farm", "t-one")) == 200
assert [ask("/v1/health", x) for x in ("", token, a.pass_("agent", "t-one"), a.pass_("farm", "t-three"))] == [401] * 4
assert [ask(p, a.pass_("farm", "t-one")) for p in ("/agents/t-two/x", "/v1/index-jobs/x", "/v1/embed")] == [404] * 3

# the service restarted: the machines are found again, none started twice
a = make()

a.start()
assert set(a.at) == {"t-one", "t-two"} and len(starts()) == started

# one that ends is saved without its sign-in; its folder lost, the next request has all of it back
web = web_of()
try:
    web.get("/agents/t-one/stop")
except Exception:
    pass
a.keep()
assert "t-one" in kept and not a.meta("t-one")["dirty"], a.meta("t-one")
# asked for again while its home is on its way to R2: it starts at once, and what it does since is saved next time
memory[0] = 50
a.note("t-one", dirty=True)
put_up, a.ask = a.ask, lambda method, id, *x: (method == "PUT" and web.get("/agents/t-one/x"), put_up(method, id, *x))[1]
a.save("t-one")
a.ask = put_up
assert "t-one" in a.at and a.meta("t-one")["dirty"]
a.kill("t-one"); a.keep()
assert not a.meta("t-one")["dirty"]
a.forget("t-one")
assert web.get("/agents/t-one/x").json()["note"] == "kept"
assert not (a.dir / "t-one/home/auth.json").exists()

# it says which only it can answer for: up, or not all in R2 yet
assert a.load()["held"] == ["t-one", "t-two"], a.load()
a.kill("t-one"); a.at.pop("t-one")
assert "t-one" in a.load()["held"]
a.keep()
assert "t-one" not in a.load()["held"]
# worked on by another of the workspace's servers since: the copy left here is not opened, R2's is
import hashlib, subprocess
(tmp / "elsewhere").mkdir()
(tmp / "elsewhere/note").write_text("from another server")
subprocess.run(["tar", "--zstd", "-cf", tmp / "elsewhere.tar.zst", "-C", tmp / "elsewhere", "."], check=True)
packed = (tmp / "elsewhere.tar.zst").read_bytes()
kept["t-one"] = (packed, hashlib.sha256(packed).hexdigest())
assert web.get("/agents/t-one/x").json()["note"] == "from another server"
a.kill("t-one"); a.keep()
(a.dir / "t-one/home/here").touch()  # nothing newer there: the copy here is opened as it is
assert web.get("/agents/t-one/x").json()["note"] == "from another server" and (a.dir / "t-one/home/here").exists()
web.post("/agents/t-one/note", content="kept")

# a saved home that comes back changed is refused, never opened
web.get("/agents/t-two/x")
a.kill("t-two"); a.keep(); a.forget("t-two")
kept["t-two"] = (kept["t-two"][0] + b"x", kept["t-two"][1])
r = web.get("/agents/t-two/x")
assert r.status_code == 502 and "changed" in r.json()["detail"], r.text

# long idle, it goes from the disk once saved, and not before
a.kill("t-one"); a.keep()
a.note("t-one", at=0, dirty=False); a.keep()
assert not (a.dir / "t-one").exists() and "t-one" in kept
# this server given to another workspace: the last one's is put away, never opened, and is there when it's back
memory[0] = 50
theirs = web_of(OTHER)
assert theirs.get("/agents/t-one/x").json()["note"] is None and "t-one" in kept
theirs.post("/agents/t-one/note", content="theirs")
assert web.get("/agents/t-one/x").json()["note"] == "kept" and "b/t-one" in kept
assert theirs.delete("/agents/t-one").status_code == 404 and "t-one" in kept
# deleted: nowhere at all
web.get("/agents/t-one/x")
assert web.delete("/agents/t-one").json()["dropped"] and "t-one" not in kept and not (a.dir / "t-one").exists()
for id in ("t-one", "t-two"):
    a.kill(id)
print("host-agents: ok")
