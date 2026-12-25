# A farm job's media by hash: its inputs come from R2 by their Git LFS object ids,
# through URLs raea's LFS signed for the agent VM that sent the job, into a cache on the farm's volume keyed by hash, so a
# file is fetched once across every job and each is checked against its hash; the job's own media (a render, a
# sound) goes to R2 the same way, PUT to URLs signed for it, and the agent VM writes only pointer files. The farm never holds
# a raea credential, only signed URLs that each reach one object.
#
#   .raea-cloud-media.json   in the job's folder, from the agent VM: {"objects": [{"path", "oid", "size", "href", "header"}]}
#                            An object with no href is one the agent VM sent the farm itself (PUT /v1/blobs/OID, farm.py:
#                            a project not in raea's LFS, 11-25): it is used from the cache, and only from there
#   fetch(work, cache, ...)  each object into the cache (once), then into its path in the job's folder
#   outputs(work, changed)   the job's media among what it made or changed: [{"path", "oid", "size"}]
#   upload(work, objects)    PUTs each to its signed URL: [{"path", "oid", "href", "header"}]

import uuid
import hashlib
import json
import os
import shutil
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

MANIFEST = ".raea-cloud-media.json"
# media by type, whatever the size, and anything at or over LARGE (the app's host/repo.ts MEDIA and LARGE)
MEDIA = set(
    "mp4 mov m4v webm mkv avi mxf mp3 wav aiff aif flac m4a ogg opus caf png jpg jpeg heic heif webp gif tif tiff exr hdr "
    "psd blend glb gltf fbx obj usd usdz abc ply splat spz ktx2 ttf otf woff woff2 zip tar gz zst safetensors onnx bin npz "
    "npy pdf".split()
)
LARGE = 4 * 1024 * 1024
CHUNK = 1 << 20
# Cloudflare refuses Python's own User-Agent (Python-urllib) on raea's domains with a 403, signed URL or not
AGENT = {"user-agent": "raea-farm/1"}


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(CHUNK), b""):
            h.update(b)
    return h.hexdigest()


def inside(work, rel):
    p = os.path.realpath(os.path.join(work, rel))
    return p == os.path.realpath(work) or p.startswith(os.path.realpath(work) + os.sep)


# the most an original of unknown size may be: a link that answers with more is refused before it fills the volume
UNKNOWN_MAX = 40 << 30


def size_of(path):
    """a file's size, None when there's none: one stat, where exists() and getsize() were two"""
    try:
        return os.stat(path).st_size
    except OSError:
        return None


def get(href, header, dest, limit=None):
    req = urllib.request.Request(href, headers={**AGENT, **(header or {})})
    with urllib.request.urlopen(req, timeout=600) as r, open(dest, "wb") as f:
        if limit:
            n = 0
            while chunk := r.read(8 << 20):
                n += len(chunk)
                if n > limit:
                    raise ValueError(f"media: {href.split('?')[0]} is over {limit >> 30} GB, more than an original of unknown size may be")
                f.write(chunk)
            return
        shutil.copyfileobj(r, f, CHUNK)


def probe(href, header):
    """One byte through the job's own signed URL: a cached file is used only when the account could fetch it"""
    req = urllib.request.Request(href, headers={**AGENT, "range": "bytes=0-0", **(header or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        r.read(1)


def put(href, header, src, size):
    with open(src, "rb") as f:
        # as git-lfs's basic transfer sends it
        head = {**AGENT, "content-type": "application/octet-stream", **(header or {}), "content-length": str(size)}
        req = urllib.request.Request(href, data=f, method="PUT", headers=head)
        with urllib.request.urlopen(req, timeout=1800) as r:
            r.read()


# a take being fetched, by where it's kept
bringing = {}


def fetch(work, cache, log=print, download=get, check=probe):
    """The job's media from R2 into its folder, through the cache: {objects, fetched, cached} (bytes)."""
    m = os.path.join(work, MANIFEST)
    if not os.path.exists(m):
        return {"objects": 0, "fetched": 0, "cached": 0}
    with open(m) as f:
        objects = json.load(f)["objects"]
    os.remove(m)
    os.makedirs(cache, exist_ok=True)
    t0, c0 = time.time(), time.process_time()
    fetched = cached = 0
    held = {}
    for o in objects:
        oid, path, size = o["oid"], o["path"], int(o["size"])
        if len(oid) != 64 or any(c not in "0123456789abcdef" for c in oid) or not inside(work, path):
            raise ValueError(f"media: {path!r} ({oid}) isn't a path in the job or an object id")
        # size 0: a library original whose size raea cloud doesn't know (it comes with its link); its hash alone says
        # it's the one. What the agent VM sent (no link) is held only at its own size
        have = size_of(os.path.join(cache, oid))
        held[id(o)] = have is not None and (have == size or (size <= 0 and bool(o.get("href"))))
    # a hash alone doesn't open the cache: the job's URL, signed for its account, has to answer for each file it holds.
    # All at once: one after another, a client D cut's 37 takes took 33 s of its job's start (12-08, round 75)
    probes = [o for o in objects if o.get("href") and held[id(o)]]
    if probes:
        t = time.time()
        with ThreadPoolExecutor(max_workers=min(16, len(probes))) as pool:
            list(pool.map(lambda o: check(o["href"], o.get("header")), probes))
        log(f"raea farm: {len(probes)} cached media files' links answered in {time.time() - t:.1f} s")
    # each take under its own name in a folder of the job's beside its work (JOB/named/OID/NAME), made here: in the
    # cache's own (cache/named/OID/NAME) each take's folder was read again from the volume after every reload, 20-55 ms
    # a take, and a client B cut's 52 takes, all already here, took 13 s of its job's start (12-08, round 82: 366
    # stats in 10.6 s, profiled on a fresh container; asked 32 at once they took as long, at 240 s of CPU)
    # what isn't here is fetched four at once, and once however many jobs want it: ten ads asked for together each
    # started on the same 6 GB of takes, one take at a time (12-24)
    def bring(o):
        oid, size, blob = o["oid"], int(o["size"]), os.path.join(cache, o["oid"])
        with bringing.setdefault(blob, threading.Lock()):
            have = size_of(blob)
            if have is not None and (have == size or size <= 0):  # another job brought it: this one's link still has to answer
                check(o["href"], o.get("header"))
                return have
            tmp = f"{blob}.part-{uuid.uuid4().hex}"
            try:
                download(o["href"], o.get("header"), tmp, *([UNKNOWN_MAX] if size <= 0 else []))
                got = sha256(tmp)
                if got != oid or (size > 0 and os.path.getsize(tmp) != size):
                    raise ValueError(f"media: {o['path']} came back as {got[:12]}…, not {oid[:12]}…")
                n = os.path.getsize(tmp)
                os.replace(tmp, blob)
                return n
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)

    missing = {o["oid"]: o for o in objects if o.get("href") and not held[id(o)]}
    with ThreadPoolExecutor(max_workers=4) as pool:
        brought = dict(zip(missing, pool.map(bring, missing.values())))
    job = os.path.abspath(work)
    names = os.path.join(os.path.dirname(job), "named") if os.path.basename(job) == "work" else None
    for o in objects:
        oid, path, size = o["oid"], o["path"], int(o["size"])
        blob = os.path.join(cache, oid)
        if not o.get("href"):
            # sent by the agent VM over the farm's own token (PUT /v1/blobs), checked against its hash as it came
            if not held[id(o)]:
                raise ValueError(f"media: {path} ({oid[:12]}…) was never sent to the farm")
            cached += size
        elif held[id(o)]:
            cached += size if size > 0 else os.path.getsize(blob)
        else:
            fetched += brought[oid]
        dest = os.path.join(work, path)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        try:
            os.remove(dest)
        except FileNotFoundError:
            pass
        # a link into the cache, not a copy: a project's footage is gigabytes, the same across every job (11-25); every
        # container of the job mounts the volume at the same place, so the link resolves on the GPUs too. It ends at a
        # file with the take's own name (JOB/named/OID/NAME, a hard link to the blob): a bundler follows the link, and
        # a composition that knows its takes by name (Framed's faces) found only a hash and framed every shot centred
        try:
            os.symlink(named(cache, oid, path, names), dest)
        except OSError:
            shutil.copyfile(blob, dest)
    # with its own wall and CPU: an agent VM's four cuts at once took 9-18 s of CPU here with nothing from R2 (round 80), where
    # the same lookups on an idle farm take hundredths of a second
    log(f"raea farm: {len(objects)} media files by hash, {fetched / 1e6:.1f} MB from R2, {cached / 1e6:.1f} MB already here,"
        f" in {time.time() - t0:.1f} s (CPU {time.process_time() - c0:.1f} s)")
    return {"objects": len(objects), "fetched": fetched, "cached": cached}


# the flags of a raea command that name a file or folder it writes
WRITES = ("-o", "--out", "--audio", "--manifest")


def unlink_written(work, args, log=print):
    """Each link into the cache at a path the command writes (its -o file or folder, --audio, --manifest) taken out of
    the job before it runs, so it writes a file of its own. A file the agent VM had there already (last render's stills in
    review/) came by hash as a link to the cache: the render wrote through the link into the cache's blob, so the cache
    held new bytes under the old hash, and the link went back to the agent VM, which found no such file (12-07, round 44's 3D
    run: review/frame-0000N.png -> /farm/blobs/named/..., five reads failed). The number taken out."""
    n = 0
    for flag, value in zip(args, args[1:]):
        if flag not in WRITES or not inside(work, value):
            continue
        p = os.path.join(work, value)
        if os.path.islink(p):
            os.remove(p)
            n += 1
        elif os.path.isdir(p):
            for base, _, files in os.walk(p):
                for f in files:
                    q = os.path.join(base, f)
                    if os.path.islink(q):
                        os.remove(q)
                        n += 1
    if n:
        log(f"raea farm: {n} files the command writes were links to the cache, taken out first")
    return n


def named(cache, oid, path, names=None):
    """the blob under the take's own name, NAMES/OID/NAME (the job's own folder of them; cache/named when none is given):
    a hard link (the same file, no space), else the blob"""
    blob = os.path.join(cache, oid)
    out = os.path.join(names or os.path.join(cache, "named"), oid, os.path.basename(path))
    try:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        os.link(blob, out)
        return out
    except FileExistsError:
        pass
    except OSError:
        return blob
    try:
        if os.path.samefile(out, blob):
            return out
        tmp = f"{out}.part-{uuid.uuid4().hex}"
        os.link(blob, tmp)
        os.replace(tmp, out)
        return out
    except OSError:
        return blob


def is_media(path, size):
    ext = path.rsplit(".", 1)[-1].lower() if "." in os.path.basename(path) else ""
    return ext in MEDIA or size >= LARGE


def outputs(work, changed):
    """The job's media among the files it made or changed (paths relative to work), each with its hash and size. Files
    meant for outside the project (.raea-cloud-out) aren't: they go back whole, to be moved where the agent VM asked."""
    out = []
    for rel in changed:
        p = os.path.join(work, rel)
        if rel.startswith(".raea-cloud-out") or not os.path.isfile(p) or os.path.islink(p):
            continue
        size = os.path.getsize(p)
        if is_media(rel, size):
            out.append({"path": rel, "oid": sha256(p), "size": size})
    return out


def upload(work, objects, log=print, send=put):
    """Each named output PUT to its signed URL: {uploaded, bytes}. An object without an href is one R2 has already."""
    n = total = 0
    for o in objects:
        if not o.get("href"):
            continue
        if not inside(work, o["path"]):
            raise ValueError(f"media: {o['path']!r} isn't a path in the job")
        p = os.path.join(work, o["path"])
        size = os.path.getsize(p)
        send(o["href"], o.get("header"), p, size)
        n += 1
        total += size
    log(f"raea farm: {n} media files to R2, {total / 1e6:.1f} MB")
    return {"uploaded": n, "bytes": total}
