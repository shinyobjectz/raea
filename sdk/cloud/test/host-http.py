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
print("host-http: ok")
