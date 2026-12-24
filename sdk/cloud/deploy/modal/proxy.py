# raea cloud's library proxies on Modal (index-run.ts, 12-02): a video's 540p copy, made once per version of the file and
# kept in R2 by its source's SHA-256. Its own app, beside raea-ingest's indexer, so it deploys without the indexer's
# bundle. From sdk/cloud:
#
#   MODAL_PROFILE=raea modal deploy deploy/modal/proxy.py
#
#   POST /v1/proxy-jobs {url, put, ticket}   a job: the file fetched from url, its proxy written through the Worker's
#                                            put (/u/<prefix>/) with ticket (exp=&sig=) -> {id}
#   GET  /v1/proxy-jobs/ID                   {state: running} | {state: done, sha256, proxy, bytes...} | {state: failed, error}
#   GET  /healthz                           {ok, commit}: the commit it was deployed from (stamp.py)
#
# Every call but /healthz carries Authorization: Bearer RAEA_INGEST_TOKEN (Modal secret raea-ingest, as raea-ingest's).

import os

import modal

# the commit this deploy is of (stamp.py), which /healthz says
if modal.is_local():
    from stamp import deploy_commit

    COMMIT = deploy_commit("raea-proxy")
else:
    COMMIT = os.environ.get("RAEA_COMMIT", "")
app = modal.App("raea-proxy", image=modal.Image.debian_slim(python_version="3.12").apt_install("ffmpeg").pip_install("fastapi[standard]").env({"RAEA_COMMIT": COMMIT}).add_local_python_source("library_media"))
secret = modal.Secret.from_name("raea-ingest")


@app.function(cpu=1, memory=1024, secrets=[secret], timeout=300, scaledown_window=120)
@modal.concurrent(max_inputs=16)
@modal.asgi_app()
def api():
    from fastapi import FastAPI, HTTPException, Request

    web = FastAPI()
    token = os.environ["RAEA_INGEST_TOKEN"]

    def check(req: Request):
        if req.headers.get("authorization", "").removeprefix("Bearer ") != token:
            raise HTTPException(401, "a raea ingest token is needed (Authorization: Bearer)")

    @web.post("/v1/proxy-jobs")
    async def submit(req: Request):
        check(req)
        b = await req.json()
        if not isinstance(b.get("url"), str) or not b["url"].startswith("https://"):
            raise HTTPException(400, "url is the file's https address")
        if not isinstance(b.get("put"), str) or not b["put"].startswith("https://") or not b["put"].endswith("/") or not isinstance(b.get("ticket"), str):
            raise HTTPException(400, "put is the Worker's /u/<prefix>/ and ticket its exp=&sig=")
        call = await proxy_job.spawn.aio(b["url"], b["put"], b["ticket"])
        return {"id": call.object_id}

    @web.get("/v1/proxy-jobs/{job}")
    async def collect(job: str, req: Request):
        check(req)
        try:
            out = await modal.FunctionCall.from_id(job).get.aio(timeout=0)
        except modal.exception.FunctionTimeoutError:
            return {"state": "failed", "error": "the file took over an hour"}
        except (TimeoutError, modal.exception.TimeoutError):
            return {"state": "running"}
        except Exception as e:
            return {"state": "failed", "error": str(e)[:300]}
        return {"state": "failed", **out} if out.get("error") else {"state": "done", **out}

    @web.get("/healthz")
    def healthz():
        return {"ok": True, "commit": COMMIT}

    return web


# the proxy itself is library_media.py's
@app.function(cpu=4, memory=4096, secrets=[secret], timeout=3600, max_containers=12, scaledown_window=20)
def proxy_job(url: str, put: str, ticket: str) -> dict:
    import library_media

    return library_media.proxy(url, put, ticket)
