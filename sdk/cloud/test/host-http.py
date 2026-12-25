"""The host farm's HTTP (deploy/host/farm_host.py): its token, blobs whole and in parts, a job from start to end."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from farm_host import CUT, farm, host  # its stand-in for Docker

# the server's tar is GNU's; a Mac's own lacks one option it is given (names from a list taken as names, never as options)
if "GNU tar" not in subprocess.run(["tar", "--version"], capture_output=True, text=True).stdout:
    shim = Path(tempfile.mkdtemp()) / "tar"
    shim.write_text('#!/bin/bash\na=()\nfor x; do [ "$x" = --verbatim-files-from ] || a+=("$x"); done\nexec /usr/bin/tar "${a[@]}"\n')
    shim.chmod(0o755)
    os.environ["PATH"] = f"{shim.parent}:{os.environ['PATH']}"

from fastapi.testclient import TestClient
import importlib.util

spec = importlib.util.spec_from_file_location("served", Path(host.__file__).with_name("farm_host.py"))
served = importlib.util.module_from_spec(spec)
spec.loader.exec_module(served)

f, token = farm("http"), "t" * 40
web = TestClient(served.app(f, token), headers={"authorization": f"Bearer {token}"})
assert web.get("/v1/health", headers={"authorization": "Bearer no"}).status_code == 401
assert web.get("/v1/health").json()["raea"] == "0.2.0-main.bbbbbbbbbb"
assert web.get("/v1/health", headers={"x-raea-build": "a" * 40}).json()["commit"] == "aaaaaaaaaa"
data = bytes(range(256)) * 10
oid = hashlib.sha256(data).hexdigest()
have = lambda: web.post("/v1/blobs/have", json={"objects": [{"oid": oid, "size": len(data)}]}).json()["have"]
put = lambda body, q="": web.put(f"/v1/blobs/{oid}?size={len(data)}{q}", content=body).status_code
assert put(b"wrong") == 400 and have() == []
assert put(data[1000:], "&at=1000") == 409
assert put(data[:1000], "&at=0") == 200 and have() == []
assert put(data[:1000], "&at=0") == 200  # the first sent again: its answer was lost
assert put(data[1000:], "&at=1000") == 200 and have() == [oid]
assert (f.blobs.dir / oid).read_bytes() == data and not list(f.blobs.dir.glob("*.part*"))
assert web.put(f"/v1/blobs/..%2f{oid}?size=1", content=b"x").status_code in (400, 404)

import io, tarfile
b = io.BytesIO()
with tarfile.open(fileobj=b, mode="w") as t:
    i = tarfile.TarInfo("edit.tsx"); i.size = 1; t.addfile(i, io.BytesIO(b"x"))
r = web.post("/v1/jobs", params={"args": json.dumps(CUT)}, content=b.getvalue()).json()
got, n = {}, 0
while "exit" not in got:
    got = web.get(f"/v1/jobs/{r['id']}?from={n}").json()
    n = got["next"]
assert got["exit"] == 0
out = web.get(f"/v1/jobs/{r['id']}/out?as=tar")
assert out.status_code == 200, out.text
names = tarfile.open(fileobj=io.BytesIO(out.content)).getnames()
assert "out/cut.mp4" in names, names
assert web.delete(f"/v1/jobs/{r['id']}").status_code == 200 and web.get(f"/v1/jobs/{r['id']}").status_code == 404
assert web.post("/v1/jobs", params={"args": '"x"'}, content=b"").status_code == 400
assert web.get("/v1/shell").status_code == 404

# a main build brought as a blob (deploy/roll.sh): in place whole and used from then on; the oldest go but one in use
at = Path(tempfile.mkdtemp())
docker = at / "docker"
docker.write_text(f'#!/bin/sh\n[ "$1" = ps ] && echo x || echo "/home {f.root}/builds/aaaaaaaaaa "\n')
docker.chmod(0o755)
os.environ["PATH"] = f"{at}:{os.environ['PATH']}"


def build(short, says=None):
    b, v = io.BytesIO(), f"0.2.0-main.{short}"
    with tarfile.open(fileobj=b, mode="w:gz") as t:
        x = f"#!/bin/sh\necho {says or v}\n".encode()
        i = tarfile.TarInfo(f"raea-{v}/bin/raea"); i.size, i.mode = len(x), 0o755; t.addfile(i, io.BytesIO(x))
    d = b.getvalue(); o = hashlib.sha256(d).hexdigest()
    assert web.put(f"/v1/blobs/{o}?size={len(d)}", content=d).status_code == 200
    r = web.post(f"/v1/builds/{v}?oid={o}")
    return r.status_code if r.status_code != 400 or says else r.text


assert build("cccccccccc", "0.2.0-main.other") == 400 and web.get("/v1/health").json()["commit"] == "bbbbbbbbbb", "one that isn't what it says is refused"
assert web.post(f"/v1/builds/0.2.0-main.cccccccccc?oid={'0' * 64}").status_code == 404
import time
aged = lambda n: os.utime(f.root / "builds" / (n * 10), (time.time() - 1000 + ord(n),) * 2)  # what orders them
aged("a"), aged("b")
for n in "cdef":
    got = build(n * 10)
    assert got == 200, got
    assert web.get("/v1/health").json()["commit"] == n * 10
    aged(n)
left = sorted(d.name[0] for d in (f.root / "builds").iterdir())
assert left == ["a", "d", "e", "f"], left
assert not list(f.root.glob("build.*"))
print("host-http: ok")
