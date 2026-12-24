# How the farm (farm.py) splits a job: which kind of job it is, how many GPUs a render is worth, the runs of frames
# each one takes, what it will cost, and the encode at the end. No Modal here, so test/farm_plan.py runs it on a laptop
# with stand-in GPUs.

import json
import math
import os
import re
import shutil
import threading

import farm_keys
import farm_proxy
import time

import prices

VIDEO = (".mp4", ".mov")
COMPOSITION = re.compile(r"\.(tsx|ts|jsx|js|mjs)$")
# frames rendered on the first GPU after frame 0, to time a frame before the rest go out
FIRST = 8
# a GPU's start (container, raea or Blender, the scene) kept to at most this share of what it does
SHARE = 0.2


def split_out(args):
    """The arguments without -o OUT, and OUT."""
    if "-o" not in args:
        return list(args), None
    i = args.index("-o")
    return args[:i] + args[i + 2 :], args[i + 1] if i + 1 < len(args) else None


def drop_flag(args, flag):
    """The arguments without FLAG VALUE, and VALUE (None when it isn't there)."""
    if flag not in args:
        return list(args), None
    i = args.index(flag)
    return args[:i] + args[i + 2 :], args[i + 1] if i + 1 < len(args) else None


def frames_unapplied(args, length):
    """What to say when a render's --frames N isn't the length its piece turned out to have, else None. --frames (as
    --w, --h and --fps) sizes a file that has no <Composition> or config; a <Composition> keeps its own length, and raea
    says so in a NOT APPLIED line that no run's log brought back here (a box's smoke test: `--frames 12` echoed,
    then "90 frames" with no word why)."""
    said = drop_flag(args, "--frames")[1]
    try:
        n = int(float(said))
    except (TypeError, ValueError):
        return None
    if n == length:
        return None
    return (f"raea farm: NOT APPLIED  --frames {n}: the composition says its length is {length} frames, so all {length} are drawn "
            "(--frames only sets the length of a file with no <Composition> or config)")


def splittable(args):
    """A `raea render` of a composition to a video or a folder, every frame: the farm can split it."""
    if not args or args[0] != "render" or any(a in args for a in ("--frame", "--at", "--review", "--bundle", "--audio")):
        return False
    rest, out = split_out(args)
    return out is not None and (out.endswith(VIDEO) or not os.path.splitext(out)[1]) and any(COMPOSITION.search(a) for a in rest[1:])


# how often a job's log says it's still waiting on a GPU run: from outside, a run queued behind the workspace's GPU
# limit and one still drawing look the same, and a silent wait read as a stall (11-30: The agency's agents said "stalled
# before frame 0" while another app held all 10 of the workspace's GPUs)
WAIT_SAY_S = 30


def waited(fn, log, *a, **kw):
    """fn.remote(*a, **kw), saying in the log every WAIT_SAY_S that it has no answer yet."""
    if not hasattr(fn, "spawn"):
        return fn.remote(*a, **kw)
    try:
        import modal.exception as me
        timeouts = (TimeoutError, me.TimeoutError)
    except Exception:
        timeouts = (TimeoutError,)
    call = fn.spawn(*a, **kw)
    t = time.time()
    while True:
        try:
            return call.get(timeout=WAIT_SAY_S)
        except timeouts as e:
            # Modal's FunctionTimeoutError is a TimeoutError too: the run itself ran out of time, so it goes up as
            # .remote() raised it, not waited on again (it would answer the same at once, forever)
            if type(e).__name__ == "FunctionTimeoutError":
                raise
            log(f"raea farm: waiting {time.time() - t:.0f} s for a GPU run to answer (queued while the workspace's GPUs are busy, or still drawing)")


def gpus_for(frames, frame_s, start_s, most):
    """The GPUs worth starting for `frames` frames of `frame_s` each, when each one first spends `start_s`: the most that
    keep each one's start at most SHARE of its time, never more than `most`."""
    if frames <= 0:
        return 0
    if frame_s <= 0:
        return min(most, frames)
    worth = start_s * (1 - SHARE) / SHARE  # the work (s) that makes a start worth it
    k = math.floor(frames * frame_s / worth + 1e-9) if worth > 0 else frames
    return max(1, min(most, frames, k))


# a GPU takes up to this many parts of a long job, one after another from the job's queue, so a slow card (an L4 among
# L40Ss) ends up drawing fewer frames instead of holding up the job
PARTS = 4
# containers with no GPU are all the same machine, so a queue only evens out frames that cost more in one stretch than
# another: 2 parts each. At 4 an 894-frame ad went out as 32 parts of 28 frames, each paying about 5 s to start
# (raea, the composition, each clip read on from its last keyframe) for 10 s of frames (11-30)
CPU_PARTS = 2
# A video with no 3D (its keys say so) is planned for the time it takes, not the containers' seconds (12-03, Shane: "no
# workflow should take more than 20 minutes"): its runs go out at once, with no timed first run before them (that run
# and its wait were 15-25 s of every render), each run at least FLAT_PART frames, on as many containers as the job may
# have. A 1080x1920 ad cut drew 0.46-0.69 s a frame on a container with no GPU (11-30, 12-03), which FLAT_FRAME_S plans
# the bill by.
# 64 since 12-13 (24 before): a 36 s cut on 8, 16 and 32 parts drew in 56, 56 and 57-86 s, its parts billed $0.033,
# $0.054 and $0.098 (Bill), so past about 8 more parts only cost more; but one run in three answered late, and is sent
# again only at 1.5 times the slowest part (on 9 parts of 120 frames the cut then took 128 s). So a 20 s cut goes out
# as 10 parts, a 36 s one as 17, and only one over 68 s as 32
FLAT_PART = 64
FLAT_FRAME_S = 0.6
# a run still out once this share of a job's runs are in, and after HEDGE_AFTER times the slowest finished one (or
# HEDGE_MIN_S more than it), is sent again to another container, and the first answer is kept (12-03: one of 21 runs took
# 81 s where the others took 11-15, and the whole render waited on it)
# 12-07, a client B cut's 32 runs: each waited 3-17 s to start (median 9) and drew in 6-22 s, but one slow container
# took 58.8 s and the job waited on it. Measured against the slowest finished run (44 s, a second slow one), its copy
# would have gone at 65 s; against the median it would go near 37 s and save about 12 s. If round logs show such
# stragglers often, measure against the median.
# 12-08, round 92, a client B cut's 32 runs: most were in 15-25 s after they were asked for, the slowest finished one
# 93 s (cold starts, and an answer that came 66 s after its run ended), and one run waited 140 s for a container before
# its copy went, which drew it in 15 s: the cut's job took 187 s, the render call 231. A run is now sent again at
# whichever comes first, HEDGE_AFTER times the slowest finished run or HEDGE_MEDIAN times the median one (that run's
# copy at about 66 s); a run sent again costs a CPU container's few seconds, and the first answer is kept.
HEDGE_SHARE = 0.7
HEDGE_AFTER = 1.5
HEDGE_MEDIAN = 3.0
HEDGE_MIN_S = 8.0
# a video part's start is never planned at less than this (s): the timed run's own start is measured on a warm
# container with the clips' first frames, and came out at 2.8-3.6 s where the parts after it paid about 5
PART_START = 5.0


def parts_per_gpu(frames, k, frame_s, start_s, most=PARTS):
    """How many parts each of `k` containers takes from the queue: the most (up to `most`) that keep a part's own start
    (start_s, more than a warm one needs) at most SHARE of the part. Above 1 only when the limit capped `k`."""
    if k <= 0 or frame_s <= 0:
        return 1
    least = start_s * (1 - SHARE) / SHARE / frame_s  # the frames a part needs for its start to be worth it
    m = 1
    while m < most and frames / (k * (m + 1)) >= least:
        m += 1
    return m


def runs(first, last, k, warm=0):
    """Frames first..last (inclusive) as `k` contiguous runs, each led by `warm` frames to drop (a renderer's history,
    Solari's light, settling): [(frames to render, the first one kept)]."""
    n = last - first + 1
    k = max(1, min(k, n))
    out, at = [], first
    for i in range(k):
        size = n // k + (1 if i < n % k else 0)
        lead = max(0, at - warm)
        out.append((list(range(lead, at + size)), at))
        at += size
    return out


# What a GPU container reserves beside its GPU, billed whether used or not; a run that takes more is billed for what
# it takes (Modal has no limit set here), so these are floors, not caps. raea's were 4 cores and 16 GiB until 11-29,
# when a 1080p cut measured 1.4 cores busy and 2.7 GB (the job's last line says each job's); Blender's is unmeasured.
# "cpu" is a container with no GPU (farm.py's raea_cpu_run), for a video with no 3D in it: on 60 frames of a 1080x1920
# ad cut from 4K footage a T4 container took 11.1 s with 2.5 cores busy and 8 cores alone took 13.9 s with 4.7 busy
# (11-30), the same picture at SSIM 0.9999, for about half the price a frame.
# A portrait part peaked at 1.9 GiB in the renderer. Leave room for helpers and let larger cuts burst.
RESERVED = {"raea": (2, 8), "blender": (4, 16), "cpu": (4, 4)}
CPU = "CPU"  # a container with no GPU, as a run's kind
# 3D is drawn by the farm's NVIDIA GPUs only with a raea whose shared device goes without INDIRECT_FIRST_INSTANCE on
# NVIDIA (engine/gpu/device features_for, 12-07): with it, driver 620.70.06 drew depth wrong on every GPU Modal has (T4 to
# H100), the farther surface over the nearer (a table over the cup on it, a mug's inside wall over its logo, the cubes
# of examples/games/lighting.tsx under its floor), with Vulkan's validation layer finding nothing wrong. A deploy whose
# raea has the fix says so with RAEA_FARM_3D_GPU=1 (farm.py); without it 3D goes to lavapipe, about 2.5 s a 1080p frame
# on 4 cores. Check a new raea or driver with test/gpu/depth.tsx and examples/games/lighting.tsx on a GPU
THREE_D_ON_GPU = os.environ.get("RAEA_FARM_3D_GPU") == "1"


def price(kind, seconds, cpu=None, memory_gib=None, busy=0.0):
    """What `seconds` of a container of `kind` cost: its GPU, its memory, and the cores it reserves or, when it kept
    more than that busy, those (Modal bills a container's use above what it reserves)."""
    c, g = RESERVED["cpu" if kind == CPU else "raea"]
    return prices.cost(kind, cpu=max(cpu or c, busy or 0), memory_gib=memory_gib or g, seconds=seconds)


SCALEDOWN = 2  # s a GPU container stays up after its last run (farm.py), billed
BOOT = 3  # s a container is billed before its Python starts: the bench's cold starts on T4, L40S, RTX PRO 6000 (3-4 s)
PART_SCALEDOWN = 5

# Per deployed build. Two coordinators admit work while the other submitted jobs wait in Modal.
# Cap auxiliary functions too, even when many cuts request proxies and checks at the same time.
def _pool(count, idle, **extra):
    return dict(max_containers=count, scaledown_window=idle, **extra)


SCALING = {
    "coordinate": _pool(2, 5, buffer_containers=0),
    "raea_cpu_run": _pool(8, PART_SCALEDOWN),
    "raea_run": _pool(1, SCALEDOWN),
    "blender_run": _pool(1, SCALEDOWN),
    "raea_proxy": _pool(2, 2),
    "floor_run": _pool(2, 5),
    "scene_run": _pool(2, 5),
    "pack_out": _pool(2, 30),
    "drop_job": _pool(2, 2),
    "api": _pool(2, 30),
}


def parallelism(query):
    """A request can lower its share. Zero CPU workers explicitly selects the GPU path."""
    cpus = SCALING["raea_cpu_run"]["max_containers"] // SCALING["coordinate"]["max_containers"]
    gpus = min(SCALING[name]["max_containers"] for name in ("raea_run", "blender_run"))
    return {"cpus": max(0, min(int(query.get("cpus", cpus)), cpus)),
            "gpus": max(1, min(int(query.get("gpus", gpus)), gpus))}


def idle_s(kind):
    """the seconds a container of `kind` stays up, billed, after its last run"""
    return PART_SCALEDOWN if kind == CPU else SCALEDOWN


class Bill:
    """What Modal bills for a job's containers: each one's life from its boot (or the job's start, for one an earlier job
    left up) to its last run's end, plus BOOT and the time it stays up idle after (idle_s), at its kind's price with
    what `job` ("raea", "blender") reserves."""

    def __init__(self, job="raea"):
        self.t0, self.tasks, self.cores, self.busiest, self.peak_mb, self.cpu, self.gib = time.time(), {}, 0.0, None, 0, *RESERVED[job]
        self.coord = None

    def coordinator(self, boot, began, cpu, gib, idle, spare):
        """the job's coordinator (farm.py coordinate): from its boot, or the job's start on one an earlier job left up, to
        now, plus BOOT and `idle`; and the `spare` ones Modal keeps up beside it as long (buffer_containers), which a
        job alone pays for whole. A 36 s cut's 8 parts were $0.033 of the $0.33 Modal billed it, its coordinators
        most of the rest (12-13)"""
        up = time.time() - max(boot, began) + (BOOT if boot >= began else 0) + idle
        self.coord = (up, spare, prices.cost(CPU, cpu, gib, up) * (1 + spare))

    def add(self, r):
        if isinstance(r, dict) and r.get("task"):
            b, e = max(r["boot"], self.t0), r["end"]
            k, b0, e0, c0 = self.tasks.get(r["task"], (r.get("kind"), b, e, 0.0))
            # a container's cores: its busiest run's, an upper bound on what it's billed above its reservation
            self.tasks[r["task"]] = (k or r.get("kind"), min(b, b0), max(e, e0), max(c0, r.get("cores") or 0))
            if (r.get("cores") or 0) > self.cores:
                self.cores, self.busiest = r["cores"], k or r.get("kind")
            self.peak_mb = max(self.peak_mb, r.get("peak_mb") or 0)
        return r

    def usd(self):
        return (self.coord[2] if self.coord else 0) + sum(price(k or "L4", e - b + BOOT + idle_s(k), *((None, None) if k == CPU else (self.cpu, self.gib)), busy=c) for k, b, e, c in self.tasks.values())

    def line(self):
        up = [(k or "L4", e - b + BOOT + idle_s(k), idle_s(k)) for k, b, e, _ in self.tasks.values()]
        # the busiest run's cores and biggest process, against what its container reserves (farm.py on(), RESERVED)
        cpu, gib = RESERVED["cpu"] if self.busiest == CPU else (self.cpu, self.gib)
        used = f"; at most {self.cores:.1f} of {cpu} cores busy and {self.peak_mb / 1024:.1f} of {gib} GB in one process" if self.cores else ""
        flat = sum(1 for k, _, _ in up if k == CPU)
        coord = f", and its coordinator and {self.coord[1]} spare ones up {self.coord[0]:.0f} s each" if self.coord else ""
        # the containers by what they are: a job with no 3D has one GPU container (frame 0's) and the rest with none
        what = f"{len(up)} GPU containers" if not flat else f"{len(up) - flat} GPU and {flat} CPU containers"
        return f"raea farm: billed about ${self.usd():.3f}: {what} up {sum(s for _, s, _ in up):.0f} s in all, {sum(i for _, _, i in up):.0f} s of it idle after their last run{coord}{used}"


def encode(frames_dir, out, fps, sound, run, start=0, frames=None):
    """The frames as OUT (H.264, high quality), with the sound when there is one; `frames` of them from `start`."""
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-start_number", str(start), "-i", f"{frames_dir}/frame-%05d.png"]
    if frames:
        cmd += ["-frames:v", str(frames)]
    if sound and os.path.exists(sound) and os.path.getsize(sound) > 44:
        cmd += ["-i", sound, "-c:a", "aac", "-b:a", "256k", "-shortest"]
    cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]
    return run(cmd)


def join(frames_dir, out, sound, run, seconds=None):
    """The runs' H.264 videos (run-FIRST.mp4) as OUT, one after another without encoding again, with the sound, cut at
    `seconds` (the piece's length). Only the runs' video tracks are read: each run has an AAC track too, whose encoder
    delay (1024 samples) moved the joined video 21 ms after the sound, and -shortest then ended it 2 frames early
    (the 894-frame ad came back as 892 on every farm render before 11-30, the live farm's included)."""
    runs_ = sorted(n for n in os.listdir(frames_dir) if re.fullmatch(r"run-\d+\.mp4", n))
    listing = os.path.join(frames_dir, "runs.txt")
    track = video_track(os.path.join(frames_dir, runs_[0]), run) if runs_ else None
    with open(listing, "w") as f:
        if track:
            f.write(f"ffconcat version 1.0\nstream\nexact_stream_id {track}\n")
        f.writelines(f"file '{n}'\n" for n in runs_)
    heard = bool(sound and os.path.exists(sound) and os.path.getsize(sound) > 44)

    def mux(gain_db=0.0):
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing]
        if heard:
            cmd += ["-i", sound, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "256k"]
            if gain_db:
                cmd += ["-af", f"volume={gain_db:.2f}dB"]
        if seconds:
            cmd += ["-t", f"{seconds:.6f}"]
        cmd += ["-c:v", "copy", "-movflags", "+faststart", out]
        return run(cmd)

    r = mux()
    # the sound's true peak held at CEILING_DBTP in the file, after the encoder: raea masters it to -1 dBTP, but AAC
    # adds a few tenths (12-06, round 41's motion job came back at -0.8 dBTP and failed raea's own check; on a Mac raea
    # masters through an AAC round trip, elsewhere it can't yet). Lowered by the overshoot and encoded again, twice at most
    gain = 0.0
    for _ in range(2):
        if r[0] or not heard:
            break
        tp = true_peak(out, run)
        if tp is None or tp <= CEILING_DBTP:
            break
        gain -= tp - CEILING_DBTP + 0.1
        r = mux(gain)
    return r


# the true peak a delivery's sound is held at (dBTP): raea check's own line (engine/runtime/check/src/sound.rs)
CEILING_DBTP = -1.0


def true_peak(path, run):
    """a file's sound's true peak (dBTP), by ffmpeg's ebur128; None when it can't say"""
    c, o, _ = run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"])
    m = re.findall(r"Peak:\s+(-?[\d.]+|-inf) dBFS", o or "")
    if c or not m or m[-1] == "-inf":
        return None
    return float(m[-1])


def video_track(path, run):
    """A video file's video track id (0x1), as the concat demuxer's exact_stream_id takes it; None when not said."""
    c, o, _ = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=id", "-of", "csv=p=0", path])
    o = (o or "").strip().splitlines()
    return o[0].strip() if not c and o and o[0].strip().startswith("0x") else None


def keep(frames_dir, out, start=0):
    """The frames as a folder of PNGs, named as raea names them (frame-00000.png is the first)."""
    os.makedirs(out, exist_ok=True)
    for i, name in enumerate(sorted(os.listdir(frames_dir))):
        shutil.move(os.path.join(frames_dir, name), os.path.join(out, f"frame-{i:05d}.png"))


def over_budget(cost, opts, log):
    """whether the job's price as planned is over its max_usd: said, and then the rest don't start"""
    if opts.get("max_usd") is None or cost <= opts["max_usd"]:
        return False
    log(f"raea farm: about ${cost:.3f} is over max_usd ${opts['max_usd']:.3f}, so the rest don't start", err=True)
    return True


def finish(frames, dest, out, sound, run, log, video, seconds=None):
    """the frames drawn, joined into the video at dest (with its sound) or kept as stills there: the job's exit code"""
    if not video:
        keep(frames, dest)
        return 0
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    c, o, s = join(frames, dest, sound, run, seconds)
    log(f"raea farm: joined {out} in {s:.1f} s" if not c else o, err=bool(c))
    return c


def spread(fn, kind, calls, log, what, bill=None, most=None, got=None, again=None):
    """`calls` on `fn`, at most `most` containers at once when there are more calls than that (each takes the next call
    as it finishes one); each finished run said in the log as it lands, and kept in `got` when given. The first
    failure's code, else 0. With `again` (a list): a run that failed, or drew 3D, isn't the job's failure: its call
    goes in `again`, for a GPU to take."""
    code = 0
    if most and len(calls) > most:
        # Changing max_containers per invocation creates an independent pool. Feed the shared pool in batches.
        for i in range(0, len(calls), most):
            code = spread(fn, kind, calls[i:i + most], log, what, bill, None, got, again)
            if code:
                return code
        return 0
    # an exception doesn't say which call raised it, so with `again` every call that didn't land goes back
    left = {c[3]: c for c in calls if len(c) > 3} if again is not None else {}
    for r in fn.starmap(calls, order_outputs=False, return_exceptions=True):
        if again is not None and stops_missing(r, log, again):
            if bill and isinstance(r, dict):
                bill.add(r)
            return 1
        c = _landed(r, kind, log, what, bill, got, again)
        if c is None:
            continue
        if again is not None:
            left.pop(r.get("first"), None)
        code = code or c
    if again is not None:
        again.extend(left.values())
    return code


def _split(r):
    """where a run's time went besides raea's own frames (farm.py raea_frames): its frames by raea's clocks, the rest of
    the raea process (its start: the bundle, the fonts, the clips opened), and the volume's reload before it"""
    if r.get("work_ms") is None or r.get("reload_s") is None:
        return ""
    own = r["work_ms"] / 1000
    b = r.get("bundle")
    shared = "" if not b else (", the job's bundle used" if not b.get("made") else ", bundled again here (the job's missed)")
    return f" ({_waited(r)}its frames {own:.1f} s, raea's start and end {max(0.0, r['s'] - own):.1f} s, reloading the volume {r['reload_s']:.1f} s{shared})"


# a container that booted less than this before its run began was started for it (a cold start), not a warm one reused
FRESH_S = 5


def _waited(r):
    """how long a run waited for a container before it began, and whether the container was started for it: 12-07, round
    60, a client D cut's 32 runs were drawn in 140 s with no reload over 5 s and the slowest run 37 s, and nothing said where
    the other 100 s went"""
    if not all(isinstance(r.get(k), (int, float)) for k in ("spawned", "began", "boot")):
        return ""
    return f"waited {max(0.0, r['began'] - r['spawned']):.1f} s for {'a new' if r['began'] - r['boot'] < FRESH_S else 'a warm'} container, "


def waits(got):
    """the runs' waits for a container, new and warm apart: [(how many, median s, most s)] for each, for the job's log"""
    out = {}
    for r in got:
        if isinstance(r, dict) and all(isinstance(r.get(k), (int, float)) for k in ("spawned", "began", "boot")):
            out.setdefault("new" if r["began"] - r["boot"] < FRESH_S else "warm", []).append(max(0.0, r["began"] - r["spawned"]))
    return {k: (len(v), sorted(v)[len(v) // 2], max(v)) for k, v in out.items()}


def answers(got, drew):
    """when the runs ended and how long their answers took to come here after: (last run's end, median lag, most lag) in
    seconds from `drew`, or None. 12-08, round 81: a client B cut's 32 runs were drawn in 111 s, its slowest run 47 s
    and its longest wait for a container 12 s, and nothing said where the other 50 s went"""
    rs = [r for r in got if isinstance(r, dict) and isinstance(r.get("end"), (int, float)) and isinstance(r.get("landed"), (int, float))]
    if not rs:
        return None
    lags = sorted(max(0.0, r["landed"] - r["end"]) for r in rs)
    return max(r["end"] for r in rs) - drew, lags[len(lags) // 2], lags[-1]


def landed_segments(got, frames):
    """Each video run's segment, sent back as bytes with its answer (farm.py raea_frames), into the job's frames as
    run-FIRST.mp4, where a kept run and the join read it; the bytes then dropped from the answer"""
    os.makedirs(frames, exist_ok=True)
    for r in got:
        body = r.pop("seg", None)
        if body:
            with open(f"{frames}/run-{r.get('first', 0):05d}.mp4", "wb") as f:
                f.write(body)


# raea's refusal of an input that isn't there: the file's path, then ffmpeg's and raea's own reader both saying so. Only
# this ends a job at its first run; a SIGILL, a driver fault or a file a reader can't decode still goes to a GPU
MISSING = re.compile(r"^REFUSED\s+(\S+): no backend reads it \(.*No such file or directory", re.M)


def missing(out):
    """the input a failed run's output says isn't there (MISSING), or None"""
    m = MISSING.search(out or "")
    return m.group(1) if m else None


def stops_missing(r, log, again):
    """A CPU run that came back refusing an input that isn't in the job ends the job here, its file and the nearest
    names in its folder said, and nothing goes to a GPU: every other run reads the same file (12-07, round 52: client
    B named footage/ClientB_Angle1_Broll1.mp4, a take the library hasn't got; its 32 runs failed on it, 6 failed
    again on GPUs, and the agent heard after 178 s). True when it did. The keys can't catch it first: they leave a
    clip whose file is missing out of their sounds (raea: "no sound file ..., so it's silent")."""
    import difflib

    path = missing(r.get("out")) if isinstance(r, dict) and r.get("code") else None
    # the run saw the volume as it was when it started; the file there now means that view was stale (a reload it
    # missed): the job goes on, the run back to a GPU as any failed run is
    if not path or os.path.exists(path):
        return False
    rel = path.split("/work/", 1)[1] if "/work/" in path else path
    folder = os.path.dirname(path)
    there = sorted(n for n in (os.listdir(folder) if os.path.isdir(folder) else []) if "." in n and not n.endswith(".json"))
    near = difflib.get_close_matches(os.path.basename(path), there, n=3, cutoff=0.5)
    log(f"raea farm: {rel} isn't in the project (no such file), so no frame that reads it can draw: the job stops at its "
        f"first run (frames from {r.get('first')}), and no GPU draws it again."
        + (f" The nearest names there: {', '.join(near)}" if near else f" {os.path.dirname(rel) or '.'}/ holds {len(there)} files"), err=True)
    again.clear()
    return True


def _said(out, n=3):
    """a failed run's last lines, the decoders' WARN lines left out (12-06: five CPU parts exited -4 and their log line
    held only symphonia's "ignoring ctts atom" warnings, so nothing said why)"""
    lines = [l for l in (out or "").strip().splitlines() if l.strip() and not l.startswith("[WARN")]
    return " | ".join(lines[-n:]) or "it printed nothing but warnings"


# what a run prints that says why it stopped: raea's own refusal (REFUSED and the reason, on stdout), an error or a panic
# (raea's, Bevy's or wgpu's log lines, ffmpeg's, Python's), and the farm's own word for a lavapipe run it failed (farm.py)
WHY = re.compile(r"^(REFUSED\b|FAILED\b|error\b|Error\b|raea: error\b|fatal\b|thread '[^']*' panicked|Traceback \(|lavapipe (couldn't|drew|can't)\b)|\bERROR\b")
ANSI = re.compile(r"\x1b\[[0-9;]*m")


def streams(stdout, stderr):
    """A run's two streams as the one text its answer carries: stderr, then stdout. raea says a render's verdict on
    stdout (REFUSED and why, or APPLIED and its checks) and its clocks, startup marks and the libraries' warnings on
    stderr. With stdout first, the answer's end was all stderr: a traced render refused with "frame 0: no two readbacks
    with its tag agreed in 240 updates" came back as ALSA's warnings and the camera's passes, exit 1, and no reason."""
    err = stderr or ""
    return err + ("\n" if err and not err.endswith("\n") else "") + (stdout or "")


def _whys(out):
    """the lines of a run's output that say why it stopped (WHY), each once, in order"""
    seen = []
    for l in ANSI.sub("", out or "").splitlines():
        l = l.strip()
        if WHY.search(l) and l not in seen:
            seen.append(l)
    return seen


def tail(out, most):
    """The end of a run's output, about `most` characters, for its answer. A line that says why the run stopped (WHY)
    and that the end has no room for is kept, before it: the first three, since the first is the cause."""
    out = out or ""
    if len(out) <= most:
        return out
    end = out[-most:]
    lost = [l for l in _whys(out[:-most]) if l not in ANSI.sub("", end)][:3]
    if not lost:
        return end
    head = "\n".join(l[:300] for l in lost) + "\n[...]\n"
    return head + end[len(head):] if len(head) < most else head


def why(out, n=3):
    """A failed run's own words for why: the lines that say so (WHY), the first `n`, else its last lines (_said)"""
    found = _whys(out)
    return " | ".join(found[:n]) if found else _said(out, n)


def ended(code):
    """how a run ended, from its code: its exit, or the signal that killed it (a crash)"""
    if not isinstance(code, int) or code >= 0:
        return f"exit {code}"
    import signal

    try:
        name = signal.Signals(-code).name
    except ValueError:
        name = f"signal {-code}"
    return f"killed by {name}"


def failed(step, r):
    """The log's line for a step of the job that failed: which step, how it ended, and its own words for why. A job
    that stopped at its first run said only that run's last 2,000 characters, and the job's exit, with nothing naming
    the step or the reason."""
    return f"raea farm: {step} failed ({ended(r['code'])}): {why(r.get('out'))}"[:900]


def last_word(code, errs):
    """A failed job's last line: its exit and the first thing that went wrong, from what its log said as errors
    (`errs`): the farm's own line for the step when there is one, else the output's own words."""
    first = next((e.strip()[len("raea farm: "):] for e in errs if e.startswith("raea farm: ")), None)
    return f"raea farm: the job failed, exit {code}: {first or why(''.join(e if e.endswith(chr(10)) else e + chr(10) for e in errs))}"[:900]


def _landed(r, kind, log, what, bill=None, got=None, again=None):
    """One run's answer (`r`, or the exception it raised) as spread() and hedged() take it: said in the log, billed, and
    kept in `got`. Its code (1 for an exception), or None when, with `again`, its call goes back for a GPU instead: it
    failed or drew 3D."""
    if isinstance(r, Exception):
        # (with `again`, said too: 11-30 a run went back to a GPU and nothing said why)
        log(f"raea farm: a run failed{' without a GPU' if again is not None else ''}: {r!r}"[:600], err=again is None)
        return None if again is not None else 1
    # when its answer was here, for answers(): the run's own end is its container's clock (farm.py life)
    r.setdefault("landed", time.time())
    if bill:
        bill.add(r)
    if again is not None and (r["code"] or (THREE_D_ON_GPU and (r.get("manifest") or {}).get("has3d"))):
        said = "it drew 3D" if not r["code"] else f"exit {r['code']}{' (SIGILL on ' + (r.get('cpu') or '?') + ')' if r['code'] == -4 else ''}: " + why(r.get("out"))
        # a host whose lavapipe dies of SIGILL (Zen 3 on some hosts only, so farm.py NO_LAVAPIPE leaves it in) is the farm's
        # own: its run goes elsewhere, and the line is a note, not an error in the render's output for the agent to act on
        # (12-08, round 65's playable: "add its CPU to farm.py NO_LAVAPIPE" twice in its render tool's answer)
        log(f"raea farm: frames from {r.get('first')} didn't draw without a GPU ({said})"[:600])
        return None
    if got is not None:
        got.append(r)
    at = f" from {r['first']}" if r.get("first") is not None else ""
    log(f"raea farm: {r.get('frames')} {what} on a {r.get('kind') or kind}{at} in {r['s']:.1f} s{_split(r)}")
    if r["code"]:
        log(r["out"], err=True)
        log(failed(f"the run of {r.get('frames')} {what}{at} on a {r.get('kind') or kind}", r), err=True)
    return r["code"]


def _ready(h):
    """a spawned run's answer, the exception it raised, or None while it's still running"""
    try:
        return h.get(timeout=0)
    except Exception as e:
        # Modal's "not yet" is a TimeoutError; its FunctionTimeoutError (the run ran out of time) is the run's answer
        if isinstance(e, TimeoutError) and type(e).__name__ != "FunctionTimeoutError":
            return None
        return e


# a pass over the runs still out asks each whether it has answered, all at once: one at a time, each a call to Modal that
# brings a finished run's segment with it, a pass over 32 runs took tens of seconds, and a run's answer came a median
# 51 s after it ended (12-08, round 89: a client D cut's runs ended 35 s into the drawing, which took 122 s)
_POLL = None


def _ready_all(hs):
    """each handle's _ready, asked together: {id(handle): answer or None}"""
    global _POLL
    if len(hs) < 2:
        return {id(h): _ready(h) for h in hs}
    if _POLL is None:
        from concurrent.futures import ThreadPoolExecutor
        _POLL = ThreadPoolExecutor(64, thread_name_prefix="farm-poll")
    return dict(zip(map(id, hs), _POLL.map(_ready, hs)))


def hedged(fn, kind, calls, log, what, bill=None, most=None, got=None, again=None, clock=time.time, pause=None, wait_s=0.5):
    """`calls` on `fn` as spread() runs them, each spawned at once (at most `most` containers), and a run still out
    once HEDGE_SHARE of them are in and it has taken HEDGE_AFTER times the slowest finished one or HEDGE_MEDIAN times
    the median one, whichever comes first (HEDGE_MIN_S more at least) sent once more: the first answer of the two is kept and the other cancelled. A run draws the same frames
    to the same files wherever it runs, so either answer is the run's."""
    if not calls:
        return 0
    pause = pause or time.sleep
    if most and len(calls) > most:
        for i in range(0, len(calls), most):
            code = hedged(fn, kind, calls[i:i + most], log, what, bill, None, got, again, clock, pause, wait_s)
            if code:
                return code
        return 0
    code = 0
    t0 = clock()
    out = {c[3]: {"call": c, "h": [fn.spawn(*c)], "at": t0, "again": False} for c in calls}
    took = []
    while out:
        ready = _ready_all([h for o in out.values() for h in o["h"]])
        for first in list(out):
            o = out[first]
            r = None
            for h in o["h"]:
                # a run sent again in this pass has no answer in it yet
                r = ready.get(id(h))
                if r is not None:
                    break
            if r is None:
                continue
            for h in o["h"]:
                try:
                    h.cancel()
                except Exception:
                    pass
            del out[first]
            took.append(clock() - o["at"])
            if again is not None and stops_missing(r, log, again):
                if bill and isinstance(r, dict):
                    bill.add(r)
                for rest in out.values():
                    for h in rest["h"]:
                        try:
                            h.cancel()
                        except Exception:
                            pass
                return 1
            if isinstance(r, dict):
                # when it was asked for, for _split's wait for a container (began and boot are the container's clocks)
                r.setdefault("spawned", o["at"])
            if again is None and gpu_again(r, o):
                # a GPU run killed by a signal (SIGABRT, SIGSEGV) is drawn once more on another container: the crash is the
                # engine's on that container, mostly as it tears down (12-08, round 62's 3D scene: "free(): chunks in
                # smallbin corrupted" after its 58 frames were written, twice, and each time the whole job failed, exit -6,
                # 87-102 s spent and the agent rendering again)
                if bill:
                    bill.add(r)
                out[first] = {"call": o["call"], "h": [fn.spawn(*o["call"])], "at": clock(), "again": False, "gpu_again": 1}
                log(f"raea farm: frames from {first} died of signal {-r['code']} on a {r.get('kind') or kind} ({_said(r.get('out'), 1)}): sent to another container once")
                continue
            c = _landed(r, kind, log, what, bill, got, again)
            if c is None and cpu_again(r, o):
                # a run whose CPU host crashed (SIGILL) or refused it goes to another CPU container once before any GPU:
                # only some hosts crash, the one that did takes no more runs (farm.py raea_cpu_run), and the GPUs are
                # few (12-07, round 57: about 10 of a client B cut's runs crashed, waited for GPUs, and its pass took 435 s)
                out[first] = {"call": o["call"], "h": [fn.spawn(*o["call"])], "at": clock(), "again": False, "cpu_again": o.get("cpu_again", 0) + 1}
                log(f"raea farm: frames from {first} sent to another CPU container first")
            elif c is None:
                again.append(o["call"])
            else:
                code = code or c
        if not out:
            break
        if took and len(calls) - len(out) >= HEDGE_SHARE * len(calls):
            slow = max(took)
            med = sorted(took)[len(took) // 2]
            late = min(max(slow * HEDGE_AFTER, slow + HEDGE_MIN_S), max(med * HEDGE_MEDIAN, med + HEDGE_MIN_S))
            for first, o in out.items():
                if not o["again"] and clock() - o["at"] > late:
                    o["again"] = True
                    o["h"].append(fn.spawn(*o["call"]))
                    log(f"raea farm: frames from {first} still out after {clock() - o['at']:.0f} s (the others took {med:.0f} s median, {slow:.0f} s at most): sent again, the first answer kept")
        pause(wait_s)
    return code


# the other CPU containers a run whose host crashed is sent to before a GPU: a GPU under a round's load waits minutes for a
# container (12-07, round 58: of a client E cut's 32 runs 11 crashed, 10 drew on the next CPU, and the one that crashed
# twice waited about 6 minutes for a T4 that drew it in 16 s; the cut's job took 563 s, its frames 133)
CPU_AGAIN = 3


def gpu_again(r, o):
    """whether a GPU run died of a signal (a negative exit) and hasn't been sent again for one"""
    return isinstance(r, dict) and (r.get("code") or 0) < 0 and not o.get("gpu_again")


def cpu_again(r, o):
    """whether a CPU run's failure is its host's (SIGILL, or a host that refuses lavapipe: code 75), with CPU tries left"""
    return isinstance(r, dict) and r.get("code") in (-4, 75) and o.get("cpu_again", 0) < CPU_AGAIN


def timed(r, n):
    """A timed run's (seconds a frame, seconds to start): the frame from raea's own clocks over the whole frame (React,
    the page, the clips read, the draw, the encode: farm.py's work_ms) when the run says them, else from its "N ms a
    frame" line, which is React and the page alone. That line read 47 ms on a 3D film whose frames took 151 ms, so
    the plan put 892 frames on one GPU, and 205 ms on an ad whose slow stretch took 1,600 (11-30)."""
    frame_s = (r.get("work_ms") / n if r.get("work_ms") else r.get("ms") or 1000 * r["s"] / n) / 1000
    return frame_s, max(0.0, r["s"] - frame_s * n)


def raea_render(args, opts, work, log, render, cpu_env, run, reload=lambda: None, bill=None, cpu_render=None):
    bill = bill or Bill()
    id = opts["id"]
    # when the job began here, so the log says how long the steps before the drawing took (12-06: a 29 s cut's job took
    # 188 s, of which its containers drew for at most 55 s, and nothing said where the rest went)
    began = time.time()
    rest, out = split_out(args)
    # the render's own --manifest is written here once it's done (from frame 0's): left in, the probe's run had two and
    # wrote its own where the render's went, so it said no length and the job stopped unexplained (11-25: The agency's
    # four cuts, each "exit 1" after frame 0); and every GPU run would have written one into the job's folder
    rest, manifest = drop_flag(rest, "--manifest")
    # the sound, on this CPU while the GPUs draw (a video's frames come back without it)
    sound = f"/tmp/{id}.wav"
    if out.endswith(VIDEO):
        t = threading.Thread(target=lambda: run(["raea", *rest, "-o", sound], cwd=work, env=cpu_env))
        t.start()
    video = out.endswith(VIDEO)
    can_flat = bool(video and cpu_render and not opts.get("gpu") and opts.get("nv") != "1")
    # what each frame draws, as a key (farm_keys.py): read here with nothing drawn, when this raea has --keys
    # the keys' own CPU (raea's, as a child): wall over CPU is waiting, on the volume or on a host shared with other
    # coordinators (the host's load reads 0.0 in Modal's sandbox, so it isn't said) (12-07, round 52: 7 s alone, 26-43 s with a box's cuts at once)
    import resource

    kc0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    # the job's folder on the coordinator's own disk (farm.copy_here), where its keys are read and its runs draw: a run then
    # takes it with the bundle the keys made, and waits on the volume only for the media its links reach
    t0 = time.time()
    at = (opts.get("here") or (lambda: None))() if video and opts.get("keys") else None
    if at and time.time() - t0 >= 1:
        log(f"raea farm: copying the job's folder here took {time.time() - t0:.1f} s")
    at = at or work
    keyed, keys_s = farm_keys.read(rest, at, run, cpu_env, f"/tmp/{id}-keys.json") if video and opts.get("keys") else (None, 0)
    kc1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    keys_cpu = (kc1.ru_utime + kc1.ru_stime) - (kc0.ru_utime + kc0.ru_stime)
    load = ""

    def probed():
        p = bill.add(waited(render, log, id, rest, probe=True))
        if p["code"] or not p["length"]:
            log(p["out"], err=True)
            if p["code"]:
                log(failed(f"frame 0 (drawn first, on a {p.get('kind') or opts.get('gpu') or 'GPU'}, for the piece's length and size)", p), err=True)
            else:
                log("raea farm: frame 0 rendered but didn't say the piece's length, so its frames can't be shared out", err=True)
            return p, p["code"] or 1
        log(f"raea farm: {p['length']} frames at {p['w']}x{p['h']}, {p['fps'] or 30} fps; frame 0 on a {p.get('kind') or opts.get('gpu') or 'T4'} in {p['s']:.1f} s")
        return p, 0

    if keyed and keyed["has3d"] is False and can_flat:
        # its keys say the length, the size and that there's no 3D in it: no frame 0 on a GPU first
        p = {"code": 0, "length": keyed["length"], "fps": keyed["fps"], "w": keyed["width"], "h": keyed["height"], "s": 0.0, "keys": True,
             "manifest": {k: keyed[k] for k in ("width", "height", "fps", "length", "has3d")}}
        log(f"raea farm: {p['length']} frames at {p['w']}x{p['h']}, {p['fps'] or 30} fps; its frames' keys read in {keys_s:.1f} s (raea's CPU {keys_cpu:.1f} s{load}), no 3D in it")
    else:
        p, code = probed()
        if code:
            return code
    length, fps, kind = p["length"], p["fps"] or 30, p.get("kind") or opts.get("gpu") or "T4"
    if frames_unapplied(rest, length):
        log(frames_unapplied(rest, length))
    # the runs an earlier render of the piece left (kept by their frames' keys), and the frames no kept run holds
    store, hits, gaps = None, [], [(0, length - 1)]
    if keyed and not keyed["has3d"] and keyed["length"] == length and opts.get("kept", True):
        t0 = time.time()
        store = f"{opts['keys']}/{farm_keys.base(opts.get('raea'), rest, keyed, work)}"
        hits, gaps = farm_keys.cover(store, keyed["keys"])
        if time.time() - t0 >= 1:
            log(f"raea farm: the runs kept from earlier renders (the job's files by content, then the store) took {time.time() - t0:.1f} s")
        if hits:
            held = sum(n for _, n, _ in hits)
            log(f"raea farm: {len(hits)} runs kept from an earlier render hold {held} of {length} frames, so {length - held} are drawn")
    # the clips read from copies no larger than the page draws them (farm_proxy.py), after the store's name is read
    # from the originals: a draft at half size reads most of a 4K cut's footage at a quarter of its pixels
    if keyed and keyed.get("drawn") and opts.get("proxies") and gaps:
        t0 = time.time()
        if farm_proxy.use(farm_proxy.plan(keyed["drawn"], at, run, opts["proxies"]), opts["proxy_make"], log, reload):
            opts.get("proxy_commit", lambda: None)()
        if time.time() - t0 >= 1:
            log(f"raea farm: the clips' copies (which to read at the size they're drawn) took {time.time() - t0:.1f} s")
    todo = sum(b - a + 1 for a, b in gaps)
    n0, at0 = min(todo, FIRST, gaps[0][1] - gaps[0][0] + 1 if gaps else 0), gaps[0][0] if gaps else 0
    # a video with no 3D in it (frame 0's manifest says) is drawn by containers with no GPU: the page, the clips and
    # the encode are the CPU's work either way. A named GPU (opts gpu) keeps the job on it.
    gpu_render, gpu_kind = render, kind
    # a piece with 3D in it keeps its GPU, and its runs use the GPU's encoder and decoder too (CR34): on a 2D piece NVENC
    # bought nothing (300 frames: 210 s against libx264's 215 s, 11% more bytes), the page and the clips are the work
    # (opts nv "1" or "0" says so for the job, and "1" keeps it on GPUs: to measure what NVENC and NVDEC buy a cut)
    nv = opts.get("nv") == "1" or (opts.get("nv") != "0" and bool((p.get("manifest") or {}).get("has3d")))
    has3d = (p.get("manifest") or {}).get("has3d")
    flat = bool(video and cpu_render and not opts.get("gpu") and opts.get("nv") != "1" and (has3d is False or (has3d is True and not THREE_D_ON_GPU)))
    r0 = None
    # a flat video whose keys said so goes out at once: no timed first run (FLAT_PART)
    quick = bool(flat and p.get("keys"))
    if quick:
        n0 = 0
    first = list(range(at0, at0 + n0))
    if flat and n0:
        r0 = bill.add(waited(cpu_render, log, id, rest, first, at0, video=video))
        if r0["code"] or (THREE_D_ON_GPU and (r0.get("manifest") or {}).get("has3d")):
            log(f"raea farm: the first frames didn't draw without a GPU{' (' + ended(r0['code']) + ': ' + why(r0.get('out')) + ')' if r0['code'] else ''}, so the job stays on GPUs"[:700])
            flat, r0 = False, None
            if p.get("keys"):  # no frame 0 was drawn on a GPU yet: its time is what a cold GPU's start is planned by
                p, code = probed()
                if code:
                    return code
                kind = gpu_kind = p.get("kind") or opts.get("gpu") or "T4"
    if flat:
        render, kind, most = cpu_render, CPU, opts.get("cpus") or opts["gpus"]
    else:
        most = opts["gpus"]
        if n0:
            r0 = bill.add(waited(render, log, id, rest, first, at0, video=video, **({"nv": True} if nv else {})))
    if r0 and r0["code"]:
        log(r0["out"], err=True)
        log(failed(f"the first run (frames {first[0]}-{first[-1]} on a {r0.get('kind') or kind}, timed before the rest go out)", r0), err=True)
        return r0["code"]
    frame_s, start_s = timed(r0, n0) if r0 else ((FLAT_FRAME_S, PART_START) if quick else (0.0, 0.0))
    left = todo - n0
    # a container beyond the first starts cold: frame 0's whole time, less its one frame (the first is warm by now)
    cold_s = start_s if flat else max(start_s, p["s"] - frame_s)
    if quick:
        k, m = (max(1, min(most, -(-left // FLAT_PART))) if left else 0), 1
    else:
        k = gpus_for(left, frame_s, cold_s, most)
        m = parts_per_gpu(left, k, frame_s, max(start_s, PART_START) if video else start_s, CPU_PARTS if flat else PARTS)
    # each container's boot and its idle time after its last run are billed as its frames are (Bill)
    cost = price(gpu_kind, p["s"] + (0 if p.get("keys") else BOOT + idle_s(gpu_kind))) + price(kind, (r0["s"] if r0 else 0) + k * m * start_s + (k - 1) * (cold_s - start_s) + left * frame_s + k * (BOOT + idle_s(kind)), busy=(r0 or {}).get("cores") or 0)
    parts = f" in {k * m} parts" if m > 1 else ""
    on = f"{k} {kind}s" if not flat else f"{k} containers with no GPU ({'its 3D drawn in software' if has3d else 'no 3D in it'})"
    if r0:
        log(f"raea farm: {frame_s * 1000:.0f} ms a frame, {start_s:.1f} s to start; {left} frames left on {on}{parts}, about ${cost:.3f} in all")
    elif quick and left:
        log(f"raea farm: {left} frames on {on}, all at once, about ${cost:.3f} in all")
    else:
        log("raea farm: nothing to draw: every frame is in a run kept from an earlier render")
    if over_budget(cost, opts, log):
        return 3
    # a video's runs can't drop warm-up frames without encoding again, so they have none
    warm = 0 if video else opts.get("warm", 0)
    got = [r0] if r0 else []
    calls = [(id, rest, f, at, False, video, *([True] if nv and not flat else [])) for a, b, share in farm_keys.spans(gaps, n0, k * m) for f, at in runs(a, b, share, warm)] if left else []
    again = [] if flat else None
    if calls:
        # the mark that says all a run reads is on the volume (the media, the proxies, frame 0's work), so a container
        # that sees it runs without reloading (farm.py raea_frames)
        t0 = time.time()
        # the bundle the keys were read with, for every run to start from instead of bundling again (farm.py)
        # (the folder and the bundle handed to the runs by value: nothing to commit, farm.hand_on)
        handed = opts.get("share_bundle", lambda: None)()
        if isinstance(handed, str):
            log(f"raea farm: the job's folder goes to its runs by the volume: {handed}")
        if handed is not True:
            open(f"{os.path.dirname(work)}/ready", "w").close()
            opts.get("commit", lambda: None)()
        if time.time() - t0 >= 1:
            log(f"raea farm: {'handing the job on' if handed is True else 'marking the job ready'} took {time.time() - t0:.1f} s")
        log(f"raea farm: drawing starts {time.time() - began:.1f} s into the job (its keys read in {keys_s:.1f} s)")
    drew = time.time()
    code = (hedged if quick else spread)(render, kind, calls, log, "frames", bill, k, got, again) if calls else 0
    if calls:
        slowest = max([r.get("s") or 0 for r in got if r is not r0] or [0])
        log(f"raea farm: {len(calls)} runs drawn in {time.time() - drew:.1f} s, the slowest raea run {slowest:.1f} s of it (the rest is containers starting and the volume)")
        a = answers([r for r in got if r is not r0], drew)
        if a:
            log(f"raea farm: the last run ended {a[0]:.1f} s into the drawing; the runs' answers came here {a[1]:.1f} s (median), {a[2]:.1f} s at most after they ended")
        w = waits([r for r in got if r is not r0])
        if w:
            log("raea farm: the runs' wait for a container: " + "; ".join(f"{n} {k}, {med:.1f} s median, {most:.1f} s at most" for k, (n, med, most) in sorted(w.items())))
        # where the slowest run's time went, by raea's own clocks (RAEA_TIMES): a run's start was a median 21 s against 12 s
        # of frames, and nothing said what the start was (12-07, rounds 58-59)
        sr = max((r for r in got if r is not r0), key=lambda r: r.get("s") or 0, default=None)
        if sr and sr.get("times"):
            log(f"raea farm: the slowest run by raea's clocks ({sr.get('frames')} frames from {sr.get('first')}): {'; '.join(sr['times'])}"[:900])
            # and its start, mark by mark (RAEA_STARTUP_TRACE): a run's start and end were 25-40 s against 13 s of frames
            # in round 65, and raea's own clocks covered none of it
            if sr.get("startup"):
                log(f"raea farm: the slowest run's start, ms after raea was spawned: {'; '.join(sr['startup'])}"[:1200])
    if again:
        # what a container with no GPU couldn't draw, or drew 3D in (on a software rasteriser): a GPU draws it again
        log(f"raea farm: {len(again)} of {len(calls)} runs go to a GPU (they failed without one, or have 3D in them)")
        code = spread(gpu_render, gpu_kind, again, log, "frames", bill, opts["gpus"], got)
    if code:
        return code
    # each step from here says how long it took when it took a second or more (12-03: a render whose every frame was
    # kept still took 64 s between "nothing to draw" and "joined", and nothing said where; Shane: fail fast at every step)
    def took(what, t0):
        if time.time() - t0 >= 1:
            log(f"raea farm: {what} took {time.time() - t0:.1f} s")

    # the sound's run finished first: its open files in the job's folder refuse the reload that brings the other
    # containers' frames (11-25: "the volume wouldn't reload ... cwd of raea render")
    if video:
        t0 = time.time()
        t.join()
        took("the sound", t0)
    t0 = time.time()
    reload()  # what the other containers wrote (a stills run's frames; a video run's come back with its answer)
    took("reloading the volume", t0)
    frames = f"{os.path.dirname(work)}/frames"
    t0 = time.time()
    landed_segments(got, frames)
    took("writing the runs drawn", t0)
    # (a run that drew 3D after all isn't kept: its frames can hang on the frames before them)
    if store and not any((r.get("manifest") or {}).get("has3d") for r in got):
        t0 = time.time()
        farm_keys.put(store, keyed["keys"], got, frames)
        took("keeping the runs drawn", t0)
        t0 = time.time()
        got += farm_keys.take(hits, frames)
        took(f"bringing {len(hits)} kept runs", t0)
    if manifest and p.get("manifest"):
        path = os.path.join(work, manifest)
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        whole = joined(p["manifest"], [r.get("manifest") for r in got])
        if hits and keyed.get("sounds"):
            # a kept run's manifest holds the sounds of the render that drew it: the piece's own, as its keys' pass heard them
            whole["sounds"] = keyed["sounds"]
        with open(path, "w") as f:
            json.dump(whole, f, indent=2)
    return finish(frames, os.path.join(work, out), out, sound, run, log, video, length / fps)


# what a clip's pieces on either side of a run's seam share; two clips back to back differ in one of these
SAME_CLIP = ("gainDb", "rate", "bus")


def joined(probe, parts):
    """The render's manifest from its runs' own (each holds its frames, and each sound cut to them, a clip's `at` its
    source time at the run's first frame): every frame, and each clip made whole again where one run's piece ends on the
    frame the next one's starts, at the source time it should. Frame 0's (the probe's) when no run brought one.
    11-29 (client D): frame 0's alone was written, so a cut's edit was lost and nothing could check its edit points."""
    parts = [m for m in parts if m]
    if not parts:
        return probe
    out = {**probe, **{k: v for k, v in parts[0].items() if k not in ("frames", "sounds", "findings")}}
    frames = {}
    for m in parts:
        for f in m.get("frames") or []:
            frames.setdefault(f.get("frame"), f)
    out["frames"] = [frames[k] for k in sorted(frames, key=lambda x: (x is None, x))]
    seen, found = set(), []
    for m in [probe, *parts]:
        for x in m.get("findings") or []:
            key = json.dumps(x, sort_keys=True)
            if key not in seen:
                seen.add(key)
                found.append(x)
    out["findings"] = found
    snd = [m.get("sounds") for m in parts if isinstance(m.get("sounds"), dict)]
    if snd:
        fps = snd[0].get("fps") or out.get("fps") or 30
        pieces = sorted((c for s in snd for c in s.get("clips") or []), key=lambda c: (c.get("from", 0), str(c.get("key"))))
        clips = []
        for c in pieces:
            # the same source carried on across a run's seam, whatever its React key: each run numbers its nodes its own
            # way (12-04, an agency round, 22: client B's clips came back keyed n3 and n11 by turns, split at frames 60,
            # 420, 720 and 807, and the sound check called each seam a cut inside a word)
            # ... and only a piece of the same clip: two clips of one take back to back in its source time (a line split into
            # two moments) keep their own gains (12-08, round 60's client B: a +1.1 dB clip ran on into a -10.3 dB one,
            # joined as one 13 s clip at +1.1, and the sound check called the line 8 dB over the others; the agent's
            # "fix" turned a level line 7 dB down)
            prev = next((p for p in reversed(clips) if p.get("src") == c.get("src") and p.get("to") == c.get("from") and all(p.get(k) == c.get(k) for k in SAME_CLIP)), None)
            if prev is not None and abs(prev.get("at", 0) + (prev["to"] - prev["from"]) / fps - c.get("at", 0)) < 1.5 / fps:
                prev["to"] = c["to"]
                if "fadeOut" in c:
                    prev["fadeOut"] = c["fadeOut"]
                continue
            clips.append(dict(c))
        notes, lines = [], []
        for s in snd:
            notes += [n for n in s.get("notes") or [] if n not in notes]
            lines += [n for n in s.get("lines") or [] if n not in lines]
        out["sounds"] = {**snd[0], "clips": clips, "notes": notes, "lines": lines}
    return out


def blender_info(blend, work, run):
    c, o, _ = run(["blender", "-b", blend, "--python-expr", BLENDER_INFO], cwd=work)
    m = re.search(r"RAEA_INFO (\{.*\})", o)
    return json.loads(m.group(1)) if m else None


BLENDER_INFO = """
import bpy, json
s = bpy.context.scene
print("RAEA_INFO " + json.dumps({"start": s.frame_start, "end": s.frame_end, "fps": s.render.fps / s.render.fps_base,
    "engine": s.render.engine}))
"""


def blender(args, opts, work, log, render, run, reload=lambda: None, bill=None):
    """blender FILE.blend [-o OUT.mp4|DIR] [--frames A-B] [--samples N]"""
    bill = bill or Bill()
    id = opts["id"]
    rest, out = split_out(args[1:])
    blend = next((a for a in rest if a.endswith(".blend")), None)
    if not blend:
        log("raea farm: blender needs a .blend", err=True)
        return 2
    info = blender_info(blend, work, run)
    if not info:
        log(f"raea farm: Blender couldn't open {blend}", err=True)
        return 2
    first, last = info["start"], info["end"]
    if "--frames" in rest:
        a, _, b = rest[rest.index("--frames") + 1].partition("-")
        first, last = int(a), int(b or a)
    o = {"samples": int(rest[rest.index("--samples") + 1])} if "--samples" in rest else {}
    video = bool(out and out.endswith(VIDEO))
    if video:
        o |= {"video": True, "fps": info["fps"]}
    log(f"raea farm: {blend}, frames {first}-{last} ({info['engine']}), at {info['fps']:g} fps")
    r0 = bill.add(waited(render, log, id, blend, first, first, o))
    if r0["code"]:
        log(r0["out"], err=True)
        log(failed(f"Blender's first frame ({first})", r0), err=True)
        return r0["code"]
    kind = r0.get("kind") or opts.get("gpu") or "L40S"
    frame_s = r0["render_s"][-1] if r0["render_s"] else r0["s"]
    start_s = max(0.0, r0["s"] - frame_s)
    left = last - first
    k = gpus_for(left, frame_s, start_s, opts["gpus"])
    m = parts_per_gpu(left, k, frame_s, start_s)
    cost = price(kind, r0["s"] + k * m * start_s + left * frame_s, *RESERVED["blender"])
    parts = f" in {k * m} parts" if m > 1 else ""
    log(f"raea farm: frame {first} on a {kind} in {r0['s']:.1f} s ({frame_s:.1f} s rendering); {left} left on {k} {kind}s{parts}, about ${cost:.3f} in all")
    if over_budget(cost, opts, log):
        return 3
    calls = [(id, blend, f[0], f[-1], o) for f, _ in runs(first + 1, last, k * m)] if left else []
    code = spread(render, kind, calls, log, "frames", bill, k) if calls else 0
    if code:
        return code
    reload()  # the other containers' frames
    frames = f"{os.path.dirname(work)}/frames"
    return finish(frames, os.path.join(work, out or "render"), out, None, run, log, video)


def dispatch(args, opts, work, log, render, blender_render, cpu_env, run, reload=lambda: None, cpu_render=None):
    """The job: a split raea render, a split Blender render, or `raea ARGS` whole on one GPU."""
    if opts.get("gpu"):
        render, blender_render = (f.with_options(gpu=opts["gpu"], max_containers=parallelism(opts)["gpus"]) for f in (render, blender_render))
    # what the job's log says as errors, for its last line when it fails (last_word)
    errs, said = [], log

    def log(text, err=False):
        if err:
            errs.append(text)
        said(text, err)

    if args and args[0] == "blender":
        bill = Bill("blender")
        code = blender(args, opts, work, log, blender_render, run, reload, bill)
    elif splittable(args):
        bill = Bill()
        code = raea_render(args, opts, work, log, render, cpu_env, run, reload, bill, cpu_render)
    else:
        bill = Bill()
        r = bill.add(waited(render, log, opts["id"], args))
        log(r["out"], err=bool(r["code"]))
        code = r["code"]
        if code:
            log(failed(f"raea {' '.join(args)[:120]} (run whole)", r), err=True)
    if opts.get("coordinator"):
        bill.coordinator(**opts["coordinator"])
    log(bill.line())
    if code:
        log(last_word(code, errs), err=True)
    return code
