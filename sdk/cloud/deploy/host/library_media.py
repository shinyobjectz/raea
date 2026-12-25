"""A library file's proxy and its frame, made with ffmpeg alone: what proxy.py and ingest.py run on Modal and a workspace's
own render server runs in its jobs (deploy/host/library.py). Nothing here is Modal's, or holds a raea credential.

    python3 library_media.py proxy IN.json OUT.json      IN: {url, put, ticket}
    python3 library_media.py frame IN.json OUT.jpg       IN: {url, at}
"""
import json
import os
import subprocess
import sys
import tempfile

# ---- the proxy ----
# What people watch and agents look, search and rough-cut from: 540 lines on the short side (never larger than the
# original), H.264 CRF 28 veryfast, a keyframe every second so a seek lands anywhere, AAC 96 kbps stereo, faststart. On
# one the agency take (4K HEVC, 254 s, 726 MB) it was 45 MB. Written into R2 by its source's SHA-256 through the
# Worker's /u/<prefix>/<file id> with a ticket (files.ts putTicket): the job holds no raea credential, and footage kept
# twice is made once. A video already that light (H.264 in MP4, 540 lines or fewer, under 2.5 Mbps) is its own proxy.
PROXY_SHORT = 540
PROXY_LIGHT_BPS = 2_500_000
PART = 64 << 20
# every proxy says what it is in its comment tag, and ffmpeg carries the tag into what's made from it: an agent VM's renders
# and publishes read it (raea-platform harness/light.ts) so nothing made from a proxy is shown to a person as a final
LIGHT_TAG = "raea-light-copy"
AGENT = {"user-agent": "raea-ingest/1"}


def _probe(path: str) -> dict:

    r = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path], capture_output=True, text=True, timeout=120)
    try:
        return json.loads(r.stdout or "{}")
    except ValueError:
        return {}


def _picture(info: dict):
    """(width, height as shown, codec) of its first video stream, or None"""
    v = next((s for s in info.get("streams", []) if s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") != 1), None)
    if not v:
        return None
    w, h = int(v.get("width") or 0), int(v.get("height") or 0)
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    rot = rot or int(float((v.get("tags") or {}).get("rotate", 0) or 0))
    if abs(rot) % 180 == 90:
        w, h = h, w
    return w, h, v.get("codec_name", "")


def _http(method: str, url: str, body=None, json_body=None, timeout=600) -> dict:
    import urllib.request

    headers = dict(AGENT)
    data = body
    if json_body is not None:
        data = json.dumps(json_body).encode()
        headers["content-type"] = "application/json"
    if data is not None:
        headers["content-length"] = str(len(data))
    with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=headers), timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


def proxy(url: str, put: str, ticket: str) -> dict:
    import hashlib
    import urllib.error
    import urllib.request

    with tempfile.TemporaryDirectory() as d:
        src, out = os.path.join(d, "in.media"), os.path.join(d, "proxy.mp4")
        h, got = hashlib.sha256(), 0
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=300) as r, open(src, "wb") as f:
                while chunk := r.read(8 << 20):
                    h.update(chunk)
                    got += len(chunk)
                    f.write(chunk)
        except urllib.error.HTTPError as e:
            return {"error": f"couldn't fetch the file: {e.code}", "fetched": e.code}
        except Exception as e:
            return {"error": f"couldn't fetch the file: {e}"[:300]}
        sha = h.hexdigest()
        info = _probe(src)
        pic = _picture(info)
        fmt = info.get("format", {})
        bps = int(float(fmt.get("bit_rate") or 0)) or (int(got * 8 / float(fmt["duration"])) if float(fmt.get("duration") or 0) > 0 else 0)
        base = {"sha256": sha, "source_bytes": got, "seconds": round(float(fmt.get("duration") or 0), 2)}
        if not pic:
            return {**base, "proxy": None, "why": "no picture in it"}
        w, hgt, codec = pic
        if min(w, hgt) <= PROXY_SHORT and codec == "h264" and "mp4" in fmt.get("format_name", "") and 0 < bps <= PROXY_LIGHT_BPS:
            return {**base, "proxy": None, "why": "light enough to be its own", "width": w, "height": hgt}
        fid = f"file-{sha[:24]}"
        at = f"{put}{fid}?{ticket}"
        try:
            began = _http("POST", f"{at}&step=begin", json_body={})
        except urllib.error.HTTPError as e:
            return {"error": f"the Worker refused the proxy's upload: {e.code}"}
        if began.get("have"):
            return {**base, "proxy": fid, "kept": True}
        scale = f"scale='if(gt(iw,ih),-2,trunc(min({PROXY_SHORT},iw)/2)*2)':'if(gt(iw,ih),trunc(min({PROXY_SHORT},ih)/2)*2,-2)',format=yuv420p"
        r = subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-vf", scale, "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
             "-force_key_frames", "expr:gte(t,n_forced*1)", "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-metadata", f"comment={LIGHT_TAG}", "-movflags", "+faststart", out],
            capture_output=True, text=True, timeout=3300,
        )
        if r.returncode != 0 or not os.path.exists(out):
            return {"error": f"ffmpeg stopped ({r.returncode}): {(r.stderr or '')[-300:]}"}
        size, parts = os.path.getsize(out), []
        with open(out, "rb") as f:
            n = 1
            while chunk := f.read(PART):
                parts.append(_http("PUT", f"{at}&upload={began['upload']}&part={n}", body=chunk))
                n += 1
        done = _http("POST", f"{at}&step=complete&upload={began['upload']}", json_body={"parts": parts})
        pw = _picture(_probe(out))
        return {**base, "proxy": done.get("id", fid), "bytes": size, "width": pw[0] if pw else None, "height": pw[1] if pw else None}


# ---- a frame ----
# the largest file fetched for a frame: a phone's minute of 4K is about 400 MB
MAX_BYTES = 2 << 30
LONG_SIDE = 640


def probe_seconds(path: str) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True, timeout=60)
    try:
        return max(0.0, float(r.stdout.strip()))
    except ValueError:
        return 0.0


def frame(path: str, at: float) -> bytes:
    secs = probe_seconds(path)
    t = secs * min(max(at, 0.0), 0.95) if secs else 0.0
    scale = f"scale='if(gt(iw,ih),{LONG_SIDE},-2)':'if(gt(iw,ih),-2,{LONG_SIDE})'"
    for seek in (t, 0.0):
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{seek:.3f}", "-i", path, "-frames:v", "1", "-vf", scale, "-q:v", "4", "-f", "image2", "-c:v", "mjpeg", "pipe:1"], capture_output=True, timeout=120)
        if r.returncode == 0 and r.stdout:
            return r.stdout
    raise RuntimeError((r.stderr or b"no frame").decode(errors="replace")[-300:])


class Refused(Exception):
    """why no frame came of it, and the status an API says so with"""

    def __init__(self, status: int, why: str):
        super().__init__(why)
        self.status = status


def frame_of(url: str, at: float) -> bytes:
    """a frame of the video at this address"""
    import urllib.request

    with tempfile.NamedTemporaryFile(suffix=".media") as f:
        got = 0
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=120) as r:
                while chunk := r.read(1 << 20):
                    got += len(chunk)
                    if got > MAX_BYTES:
                        raise Refused(413, "the file is over 2 GB")
                    f.write(chunk)
        except Refused:
            raise
        except Exception as e:
            raise Refused(502, f"couldn't fetch the file: {e}")
        f.flush()
        try:
            return frame(f.name, at)
        except Exception as e:
            raise Refused(422, f"no frame in it: {e}")


if __name__ == "__main__":
    what, given, out = sys.argv[1:]
    with open(given) as g:
        job = json.load(g)
    if what == "proxy":
        made = json.dumps(proxy(job["url"], job["put"], job["ticket"])).encode()
    else:
        try:
            made = frame_of(job["url"], float(job.get("at", 0.1)))
        except Refused as e:
            made, out = json.dumps({"error": str(e), "status": e.status}).encode(), out + ".json"
    with open(out, "wb") as o:
        o.write(made)
