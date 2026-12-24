"""One workspace's own render server: the farm's API (deploy/modal/farm.py) on one machine, so a box uses it unchanged
(RAEA_CLOUD_GPU_URL, server/farm-door.ts). A cut is rendered whole, in a container of its own (jobs.py); its media,
words and scene go through the farm's own modules. It listens on this machine only: door.ts reaches it by a tunnel.

    RAEA_CLOUD_TOKEN   its token, known to door.ts alone
    RAEA_HOST_ROOT     jobs, blobs, builds and caches (/srv/raea/farm)
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import subprocess
import sys
import time
import uuid
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response, StreamingResponse

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "modal")]
import farm_media
import farm_scene
import farm_words
from jobs import Jobs, hexes
from library import Library

ROOT = Path(os.environ.get("RAEA_HOST_ROOT", "/srv/raea/farm"))
MODELS = os.environ.get("RAEA_HOST_MODELS", "/srv/raea/models")
SCENE_PART = 4
READERS = int(os.environ.get("RAEA_HOST_READERS", "4"))
HOLD_S = 20  # a follow is held this long for more, as the farm holds it


def app(jobs: Jobs, token: str, library: Library | None = None) -> FastAPI:
    web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    readers = ProcessPoolExecutor(READERS)

    @web.middleware("http")
    async def signed(req: Request, call_next):
        got = req.headers.get("authorization", "").removeprefix("Bearer ")
        if req.url.path != "/healthz" and got != token:
            return JSONResponse({"error": "token"}, status_code=401)
        return await call_next(req)

    def job(id: str, finished=True):
        j = jobs.get(id)
        if not j or (finished and j.exit is None):
            raise HTTPException(404, "no such finished job" if finished else "no such job")
        return j

    async def held(ready, seconds=HOLD_S):
        """`ready`'s answer once it has one, or its last when the hold is over"""
        for _ in range(int(seconds / 0.25)):
            if got := ready():
                return got
            await asyncio.sleep(0.25)
        return ready()

    @web.get("/healthz")
    def healthz():
        return PlainTextResponse("ok")

    @web.get("/v1/health")
    def health(req: Request):
        build = jobs.build(req.headers.get("x-raea-build"))
        return {"raea": build.version, "commit": build.name, "farm": True, "host": True, "jobs": [],
                "device": {"renders": "gpu", "name": jobs.device, "encoder": build.encoder}, "load": jobs.load()}

    @web.post("/v1/jobs")
    async def start(req: Request):
        q = req.query_params
        try:
            args = json.loads(q.get("args", "null"))
        except ValueError:
            args = None
        if not isinstance(args, list) or not args or not all(isinstance(a, str) for a in args):
            raise HTTPException(400, "args: a JSON array of strings")
        if jobs.full():
            raise HTTPException(503, "disk full")
        id, media = str(uuid.uuid4()), q.get("media") == "1"
        tar, h = jobs.incoming(id), hashlib.sha256(json.dumps([args, media]).encode())
        try:
            with open(tar, "wb") as f:
                async for chunk in req.stream():
                    h.update(chunk)
                    f.write(chunk)
            return {"id": await asyncio.to_thread(jobs.add, id, args, media, h.hexdigest(), req.headers.get("x-raea-build"))}
        except ValueError as e:
            raise HTTPException(400, str(e))
        finally:
            tar.unlink(missing_ok=True)

    @web.get("/v1/jobs/{id}")
    async def follow(id: str, req: Request):
        start = int(req.query_params.get("from", 0))

        def more():
            j = job(id, False)
            code, lines = j.exit, j.log()  # the exit first: a job's last lines are written before it
            return (code, lines) if code is not None or len(lines) > start else None

        code, lines = await held(more) or (None, job(id, False).log())
        return {"log": lines[start:], "next": len(lines), **({} if code is None else {"exit": code})}

    @web.get("/v1/jobs/{id}/media")
    def media_list(id: str):
        return {"objects": job(id).read("media.json", [])}

    @web.post("/v1/jobs/{id}/media")
    async def media_send(id: str, req: Request):
        j, body = job(id), await req.json()
        objects = body.get("objects") if isinstance(body, dict) else None
        if not isinstance(objects, list):
            raise HTTPException(400, "objects: [{path, oid, href, header}]")
        try:
            return await asyncio.to_thread(j.send, objects)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @web.get("/v1/jobs/{id}/out")
    async def out(id: str, req: Request):
        j = job(id)
        pack = {"gz": ["--gzip"], "tar": []}.get(req.query_params.get("as", "zst"), ["--zstd"])
        tar = j.dir / f"out-{uuid.uuid4().hex}.tar"
        r = await asyncio.to_thread(subprocess.run, ["tar", *pack, "-cf", tar, "-C", j.work, "--verbatim-files-from", "-T", j.dir / "changed.txt"], capture_output=True, text=True)
        if r.returncode:
            tar.unlink(missing_ok=True)
            raise HTTPException(500, r.stderr.strip()[-300:])
        f = open(tar, "rb")
        tar.unlink()  # read to its end by this answer alone

        def body():
            with f:
                while piece := f.read(1 << 20):
                    yield piece

        return StreamingResponse(body(), media_type="application/octet-stream")

    @web.delete("/v1/jobs/{id}")
    def drop(id: str):
        job(id, False)
        jobs.drop(id)
        return {"id": id, "dropped": True}

    @web.post("/v1/blobs/have")
    async def have(req: Request):
        objects = (await req.json()).get("objects") or []
        return {"have": [o["oid"] for o in objects[:5000] if jobs.blobs.has(str(o.get("oid", "")), int(o.get("size", -1)))], "links": 1, "parts": 1}

    @web.put("/v1/blobs/{oid}")
    async def blob(oid: str, req: Request):
        size = int(req.query_params.get("size", "-1"))
        if not hexes(oid, 64):
            raise HTTPException(400, "not an object id")
        if jobs.blobs.has(oid, size):
            return {"oid": oid, "bytes": size, "had": True}
        if jobs.full(max(size, 0)):
            raise HTTPException(503, "disk full")
        # `at`: one part of a file too large for a request, in order; an at of 0 starts it again
        at = int(q["at"]) if "at" in (q := req.query_params) else None
        tmp = jobs.blobs.dir / f"{oid}.part-{'s' if at is not None else uuid.uuid4().hex}"
        if at and (not tmp.exists() or tmp.stat().st_size < at):
            raise HTTPException(409, "a part is missing")
        with open(tmp, "r+b" if at else "wb") as f:
            f.seek(at or 0)
            f.truncate()
            async for chunk in req.stream():
                f.write(chunk)
            n = f.tell()
        if at is not None and n < size:
            return {"oid": oid, "bytes": n, "more": True}
        got = await asyncio.to_thread(farm_media.sha256, tmp)
        if got != oid or n != size:
            tmp.unlink(missing_ok=True)
            raise HTTPException(400, f"came as {got[:12]} ({n} bytes)")
        os.replace(tmp, jobs.blobs.dir / oid)
        return {"oid": oid, "bytes": n}

    @web.post("/v1/scene")
    async def scene(req: Request):
        body = await req.json()
        frames = body.get("frames") if isinstance(body, dict) else None
        if not isinstance(frames, list) or not 0 < len(frames) <= 400:
            raise HTTPException(400, "frames: 1 to 400 base64 JPEGs")
        loop = asyncio.get_running_loop()
        parts = [loop.run_in_executor(readers, farm_scene.read_scenes, frames[i:i + SCENE_PART], MODELS) for i in range(0, len(frames), SCENE_PART)]
        return {"model": "pphumanseg-2023mar+yolox-s-2022nov+ppocrv3-db-2023may+yunet-2023mar+rapidocr-ppocrv4", "frames": [r for p in await asyncio.gather(*parts) for r in p]}

    @web.post("/v1/widen")
    async def widen(req: Request):
        """the words door.ts had heard, put on their sound (farm_words.py): {words, mp3: base64}"""
        body = await req.json()
        try:
            return {"words": await asyncio.to_thread(farm_words.widen, base64.b64decode(body["mp3"]), body["words"])}
        except RuntimeError as e:
            raise HTTPException(400, str(e))

    # the workspace's library (library.py), as deploy/modal/proxy.py and ingest.py answer for it

    async def asked(req: Request, *https: str) -> dict:
        b = await req.json()
        if not isinstance(b, dict) or not all(isinstance(b.get(k), str) and b[k].startswith("https://") for k in https):
            raise HTTPException(400, f"{', '.join(https)}: https addresses")
        return b

    @web.post("/v1/proxy-jobs")
    async def proxy_job(req: Request):
        b = await asked(req, "url", "put")
        if not b["put"].endswith("/") or not isinstance(b.get("ticket"), str):
            raise HTTPException(400, "put, ticket")
        return {"id": library.add("proxy", {k: b[k] for k in ("url", "put", "ticket")})}

    @web.post("/v1/index-jobs")
    async def index_job(req: Request):
        b = await asked(req, "url")
        if b.get("kind") not in ("video", "image", "audio", "doc"):
            raise HTTPException(400, "kind: video, image, audio, doc")
        return {"id": library.add("index", {"url": b["url"], "name": str(b.get("name") or "file"), "kind": b["kind"]})}

    @web.get("/v1/proxy-jobs/{id}")
    @web.get("/v1/index-jobs/{id}")
    def library_job(id: str):
        return library.answer(id)

    @web.post("/v1/embed")
    async def embed(req: Request):
        code, said = await asyncio.to_thread(library.embed, (await asked(req)).get("texts"))
        return Response(said, code, media_type="application/json")

    @web.post("/v1/frame")
    async def frame(req: Request):
        b = await asked(req, "url")
        jpg, no = await asyncio.to_thread(library.frame, {"url": b["url"], "at": float(b.get("at", 0.1))})
        if jpg is None:
            raise HTTPException(no["status"], no["error"])
        return Response(jpg, media_type="image/jpeg")

    @web.get("/v1/floor/{call}")
    async def floor(call: str):
        if jobs.floor(call) is None:
            raise HTTPException(404, "no such floor")
        return await held(lambda: jobs.floor(call), 50) or JSONResponse({"measuring": True}, status_code=202)

    return web


def main():
    import uvicorn

    token = os.environ["RAEA_CLOUD_TOKEN"]
    if len(token) < 32:
        raise SystemExit("RAEA_CLOUD_TOKEN is too short")
    # what door.ts hears for this server's index jobs, and for nothing else (door.ts wordsPass)
    os.environ["RAEA_LIBRARY_WORDS_PASS"] = hmac.new(token.encode(), b"words", "sha256").hexdigest()
    jobs = Jobs(ROOT)
    jobs.start()
    library = Library(ROOT)
    library.start()
    uvicorn.run(app(jobs, token, library), host="127.0.0.1", port=int(os.environ.get("PORT", "8090")), log_level="warning")


if __name__ == "__main__":
    main()
