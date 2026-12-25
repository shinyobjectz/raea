"""One workspace's own server: its agents (agents.py), renders (jobs.py) and library (library.py) on one machine. An agent's
`raea render` reaches it as its farm (RAEA_CLOUD_GPU_URL, server/farm-door.ts); a cut is rendered whole, in a container
of its own. It listens on this machine only: door.ts reaches it by a tunnel.

    RAEA_CLOUD_TOKEN   its token, known to door.ts alone
    RAEA_HOST_ROOT     jobs, blobs, builds and caches (/srv/raea/farm)
    RAEA_HOST_DOOR     door.ts, for what this server has no key of its own for: words heard, homes kept (agents.py)
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import httpx
import websockets
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse, Response, StreamingResponse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import agents as vms
import farm_media
import farm_scene
import farm_words
from jobs import THREADS, Jobs, hexes
from library import Library

ROOT = Path(os.environ.get("RAEA_HOST_ROOT", "/srv/raea/farm"))
MODELS = os.environ.get("RAEA_HOST_MODELS", "/srv/raea/models")
SCENE_PART = 4
READERS = int(os.environ.get("RAEA_HOST_READERS", "4"))
HOLD_S = 20  # a follow is held this long for more, as the farm holds it


# what a run asks of the farm (server/farm-door.ts FARM_ROUTES): all an agent's machine has of this server
FARM_ROUTES = re.compile(r"/v1/(health|words|scene|floor/[A-Za-z0-9_-]+|jobs(/[0-9a-f-]{36}(/(out|media))?)?|blobs/(have|[0-9a-f]{64}))")
HOP = {"connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade", "proxy-authorization", "proxy-authenticate", "host", "content-length", "authorization", "x-raea-homes"}


def said(at: Path) -> str | None:
    """the commit named in this file, read as it's asked: update.sh writes them"""
    return at.read_text().strip() if at.exists() else None


def farm_only(web, agents: vms.Agents, token: str):
    """the farm as an agent's machine reaches it (fence.sh): its own pass, those routes, and nothing else"""
    async def asgi(scope, receive, send):
        if scope["type"] == "lifespan":
            return await web(scope, receive, send)
        if scope["type"] != "http":
            return
        given = dict(scope["headers"]).get(b"authorization", b"").decode("latin-1").removeprefix("Bearer ")
        no = 401 if not agents.farm_pass(given) else 404 if not FARM_ROUTES.fullmatch(scope["path"]) else 0
        if no:
            return await JSONResponse({"error": "token" if no == 401 else "route"}, status_code=no)(scope, receive, send)
        headers = [(k, v) for k, v in scope["headers"] if k != b"authorization"] + [(b"authorization", f"Bearer {token}".encode())]
        await web({**scope, "headers": headers}, receive, send)

    return asgi


def reader():
    """one that measures frames: on the threads renders keep to, and its share of them. OpenCV takes every thread for each
    (four of them ran 80 on this server's 20 while ten ads were asked for)"""
    import cv2
    signal.signal(signal.SIGTERM, signal.SIG_DFL)  # not the web server's, which a reader never acts on: each restart waited 90 s for it
    if hasattr(os, "sched_setaffinity"):
        os.sched_setaffinity(0, range(int(THREADS.split("-")[1]) + 1))
    os.nice(5)
    cv2.setNumThreads(max(1, (int(THREADS.split("-")[1]) + 1) // READERS))


def app(jobs: Jobs, token: str, library: Library | None = None, agents: vms.Agents | None = None) -> FastAPI:
    web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    readers = ProcessPoolExecutor(READERS, initializer=reader)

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
        return {"raea": build.version, "commit": build.name, "farm": True, "host": True, "server": said(HERE / "COMMIT"), "models": said(ROOT.parent / "models" / "COMMIT"), "update_failed": said(ROOT.parent / "update.failed"), "jobs": [], **({"agents": agents.load()} if agents else {}),
                "device": {"renders": "gpu", "name": jobs.device}, "load": {**jobs.load(), **({"library": library.going()} if library else {})}, "waits": jobs.waits.week()}

    @web.post("/v1/waits")
    async def waited(req: Request):
        """a project the platform kept queued while every place here was taken, now started: {id, waited: seconds}"""
        b = await req.json()
        if not isinstance(b, dict) or not isinstance(b.get("id"), str) or not isinstance(b.get("waited"), (int, float)):
            raise HTTPException(400, "id, waited")
        jobs.waits.began(b["id"][:64], "agent", b["waited"])
        return {"id": b["id"]}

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
            jobs.followed[id] = time.time()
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

    @web.post("/v1/builds/{version}")
    async def new_build(version: str, req: Request):
        """a main build that came as a blob (roll.sh), used from the next job and the next agent on"""
        oid = req.query_params.get("oid", "")
        if not hexes(oid, 64) or not (jobs.blobs.dir / oid).exists():
            raise HTTPException(404, "no such blob")

        def put():
            with open(jobs.blobs.dir / oid, "rb") as archive:
                return subprocess.run(["bash", str(HERE / "build.sh"), version, oid], stdin=archive, capture_output=True, text=True, env={**os.environ, "RAEA_HOST_ROOT": str(jobs.root)})

        r = await asyncio.to_thread(put)
        if r.returncode:
            raise HTTPException(400, r.stderr.strip()[-300:] or f"exit {r.returncode}")
        (jobs.blobs.dir / oid).unlink(missing_ok=True)
        return {"raea": version}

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

    @web.post("/v1/words")
    async def words(req: Request):
        """an agent's machine has a piece heard: by door.ts, which has the transcriber's key and asks widen here"""
        language = req.query_params.get("language", "")
        ask = urllib.request.Request(f"{agents.door}/v1/words" + (f"?language={language}" if re.fullmatch("[a-z]{2}", language) else ""), await req.body(),
                                     {"authorization": f"Bearer {os.environ.get('RAEA_LIBRARY_WORDS_PASS', '')}", "content-type": "audio/mpeg", "user-agent": "raea-host/1"})

        def go():
            try:
                with urllib.request.urlopen(ask, timeout=180) as r:
                    return r.status, r.read()
            except urllib.error.HTTPError as e:
                return e.code, e.read()

        code, said = await asyncio.to_thread(go)
        return Response(said, code, media_type="application/json")

    # the workspace's agents, each project's machine at its own address (agents.py)

    client = httpx.AsyncClient(timeout=httpx.Timeout(None, connect=10), limits=httpx.Limits(max_connections=200))

    async def machine(id: str, homes: str) -> str:
        try:
            return await asyncio.to_thread(agents.up, id, homes)
        except vms.Full:
            raise HTTPException(503, "full")
        except ValueError as e:
            raise HTTPException(404, str(e))
        except RuntimeError as e:
            raise HTTPException(502, str(e))

    @web.delete("/agents/{id}")
    async def agent_gone(id: str, req: Request):
        try:
            await asyncio.to_thread(agents.drop, id, req.headers.get("x-raea-homes", ""))
        except ValueError as e:
            raise HTTPException(404, str(e))
        return {"id": id, "dropped": True}

    @web.api_route("/agents/{id}/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    async def agent(id: str, path: str, req: Request):
        use = agents.use(id)
        use.__enter__()
        try:
            return await passed_on(id, req, use)
        except BaseException:
            use.__exit__(None, None, None)
            raise

    async def passed_on(id: str, req: Request, use):
        at = await machine(id, req.headers.get("x-raea-homes", ""))
        headers = [(k, v) for k, v in req.headers.raw if k.decode().lower() not in HOP] + [(b"authorization", f"Bearer {agents.pass_('agent', id)}".encode())]
        # the path as it was asked: a name with an escaped slash or question mark in it stays one name
        raw = req.scope["raw_path"].split(b"/", 3)[3] + (b"?" + req.scope["query_string"] if req.scope["query_string"] else b"")
        body = None if req.method in ("GET", "DELETE") else req.stream()
        if body is not None and (n := req.headers.get("content-length")):
            headers.append((b"content-length", n.encode()))
        try:
            r = await client.send(client.build_request(req.method, httpx.URL(at).copy_with(raw_path=b"/" + raw), headers=headers, content=body), stream=True)
        except httpx.TransportError as e:
            raise HTTPException(502, f"the machine: {e!r}")

        async def back():
            try:
                async for piece in r.aiter_raw():
                    yield piece
            finally:
                use.__exit__(None, None, None)
                await r.aclose()

        keep = {k: v for k, v in r.headers.items() if k.lower() not in HOP - {"content-length"}}
        return StreamingResponse(back(), r.status_code, headers=keep)

    @web.websocket("/agents/{id}/{path:path}")
    async def agent_socket(ws: WebSocket, id: str, path: str):
        if ws.headers.get("authorization", "").removeprefix("Bearer ") != token:
            return await ws.close(4401)
        with agents.use(id):
            await socket_on(ws, id, path)

    async def socket_on(ws: WebSocket, id: str, path: str):
        try:
            at = await machine(id, ws.headers.get("x-raea-homes", ""))
        except HTTPException as e:
            await ws.accept()
            return await ws.close(4503 if e.detail == "full" else 4502, str(e.detail)[:120])
        given = {k: v for k, v in ws.headers.items() if k.startswith("x-raea-") and k not in HOP}
        query = f"?{ws.scope['query_string'].decode()}" if ws.scope["query_string"] else ""
        try:
            async with websockets.connect(f"ws{at[4:]}/{path}{query}", additional_headers={**given, "authorization": f"Bearer {agents.pass_('agent', id)}"}, max_size=None, ping_interval=None, compression=None) as up:
                await ws.accept()

                async def there():
                    while (m := await ws.receive())["type"] == "websocket.receive":
                        await up.send(m["text"] if m.get("text") is not None else m["bytes"])

                async def here():
                    async for m in up:
                        await (ws.send_text(m) if isinstance(m, str) else ws.send_bytes(m))

                done, rest = await asyncio.wait([asyncio.create_task(there()), asyncio.create_task(here())], return_when=asyncio.FIRST_COMPLETED)
                for t in [*done, *rest]:
                    t.cancel()
                    try:
                        await t
                    except (asyncio.CancelledError, websockets.ConnectionClosed, WebSocketDisconnect, RuntimeError):
                        pass
                try:
                    await ws.close(up.close_code if up.close_code and up.close_code >= 3000 else 1000, (up.close_reason or "")[:120])
                except RuntimeError:
                    pass  # the caller had gone
        except (OSError, websockets.InvalidHandshake) as e:
            await ws.accept()
            await ws.close(4502, repr(e)[:120])

    # the workspace's library (library.py)

    async def asked(req: Request, *https: str) -> dict:
        b = await req.json()
        if not isinstance(b, dict) or not all(isinstance(b.get(k), str) and b[k].startswith("https://") for k in https):
            raise HTTPException(400, f"{', '.join(https)}: https addresses")
        if "key" in b and not (isinstance(b["key"], str) and hexes(b["key"], 64)):
            raise HTTPException(400, "key: the file and its version, hashed")
        return b

    @web.post("/v1/proxy-jobs")
    async def proxy_job(req: Request):
        b = await asked(req, "url", "put")
        if not b["put"].endswith("/") or not isinstance(b.get("ticket"), str):
            raise HTTPException(400, "put, ticket")
        return {"id": library.add("proxy", {k: b[k] for k in ("url", "put", "ticket", "key") if k in b})}

    @web.post("/v1/index-jobs")
    async def index_job(req: Request):
        b = await asked(req, "url")
        if b.get("kind") not in ("video", "image", "audio", "doc"):
            raise HTTPException(400, "kind: video, image, audio, doc")
        return {"id": library.add("index", {"url": b["url"], "name": str(b.get("name") or "file"), "kind": b["kind"], **({"key": b["key"]} if "key" in b else {})})}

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
    library = Library(ROOT, waits=jobs.waits, blobs=jobs.blobs)
    library.start()
    agents = vms.Agents(ROOT, jobs, token, os.environ.get("RAEA_HOST_DOOR", ""))
    agents.start()
    web = app(jobs, token, library, agents)
    farm = uvicorn.Server(uvicorn.Config(farm_only(web, agents, token), host=vms.GATEWAY, port=vms.FARM_PORT, log_level="warning", lifespan="off"))
    threading.Thread(target=farm.run, daemon=True).start()
    uvicorn.run(web, host="127.0.0.1", port=int(os.environ.get("PORT", "8090")), log_level="warning", ws_max_size=256 << 20, ws_ping_interval=None)


if __name__ == "__main__":
    main()
