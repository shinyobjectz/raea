# raea cloud's render farm on Modal (docs/cloud-render.feature CR4-CR8): server/jobs.ts's protocol, so a CPU box's
# `raea render` (RAEA_CLOUD_GPU_URL, server/offload.ts) and the TypeScript client use it unchanged, with one render
# split across many GPUs at once. From sdk/cloud:
#
#   MODAL_PROFILE=raea modal deploy deploy/modal/farm.py
#
#   POST /v1/jobs?args=JSON[&gpus=N][&gpu=KIND][&max_usd=X][&nv=1|0]   body: the project as a tar. {id}
#   GET  /v1/jobs/ID?from=N                                    {log, next, exit?}, held up to 20 s for more
#   GET  /v1/jobs/ID/out?as=zst|gz|tar                         the files the job made or changed (a plain read)
#   DELETE /v1/jobs/ID                                         the finished job removed, once its files have arrived;
#                                                              one nobody removes goes an hour after it finished
#   GET  /v1/jobs/ID/media                                     with media=1: the job's media outputs [{path, oid, size}],
#                                                              left out of /out
#   POST /v1/jobs/ID/media {objects: [{path, oid, href, header}]}   PUTs each to its signed URL in R2 (farm_media.py)
#   POST /v1/blobs/have {objects: [{oid, size}]}                which of a project's media the farm holds: {have: [oid],
#                                                               links: 1} (links: it fetches an original of unknown size)
#   PUT  /v1/blobs/OID?size=N                                   one media file into the farm's cache, kept when it
#                                                              hashes to OID (a box's project not in raea's LFS)
# A job's folder may hold .raea-cloud-media.json: its media by Git LFS object id with URLs signed for it, fetched from
# R2 through a cache on the volume keyed by hash instead of coming in the tar (docs/cloud-render.feature CR23).
#
# - `raea render X.tsx -o OUT.mp4|DIR`: frame 0 renders first on one GPU, to learn the piece's length and the price of
#   a frame; the frames then go out in runs to up to `gpus` GPUs (farm_plan.py sizes them), come back as PNGs, and the
#   coordinator (a CPU) encodes them with the piece's sound
# - `blender FILE.blend [-o OUT.mp4|DIR] [--frames A-B] [--samples N]`: Cycles on OptiX, split the same way
# - anything else: `raea ARGS` whole, on one GPU
# - max_usd: frame 0's price times the frames left; over it, the job stops before the rest start (exit 3)
# - the clipping check (RAEA_CLIP_CHECK) is off on the GPUs: it is an agent's lint, and on a server's CPU it took more
#   of a render than its frames (bench/gpus.py)

import json
import hashlib
import os
import re
import resource
import shutil
import subprocess
import threading
import time
import uuid

import modal
import modal.experimental

HERE = os.path.dirname(os.path.abspath(__file__))
CLOUD = os.path.dirname(os.path.dirname(HERE))


def raea_version(env=os.environ, latest=None):
    """The raea the farm renders with: RAEA_VERSION when it's set (a deploy that pins one, and every container, whose
    image carries the version it was built with), else, at a deploy, raea's newest release, as the boxes take
    (deploy/fly/box.sh). There is no fallback: a fixed one went stale and drew the boxes' compositions with a raea
    six releases old, so a deploy that can't read the newest release stops and asks for RAEA_VERSION."""
    if env.get("RAEA_VERSION"):
        return env["RAEA_VERSION"]
    try:
        v = (latest or _latest_release)()
    except Exception as e:
        raise SystemExit(f"farm: couldn't read raea's newest release ({e}); set RAEA_VERSION") from e
    if not re.fullmatch(r"\d+\.\d+\.\d+", v or ""):
        raise SystemExit(f"farm: raea's newest release read as {v!r}; set RAEA_VERSION")
    return v


def _latest_release():
    import urllib.request

    # releases/latest answers with a redirect to the newest full release's tag (never a pre-release)
    with urllib.request.urlopen("https://github.com/shinyobjectz/raea/releases/latest", timeout=20) as r:
        return r.geturl().rstrip("/").rsplit("/v", 1)[-1]


RAEA = raea_version()
BLENDER = os.environ.get("RAEA_FARM_BLENDER", "5.3.0")
# The GPUs each kind of job takes, the first Modal has free (bench/gpus.py, 11-17): raea's frames are bound by its CPU
# (React on QuickJS), so a T4 or an A10 draws them for the least a frame; Cycles gets the most samples a dollar on an
# L40S or an RTX PRO 6000 (an A100 or H100 has no RT cores: a quarter of that). L4s were scarce (a 254 s start).
RAEA_GPUS = os.environ.get("RAEA_FARM_RAEA_GPUS", "T4,A10,L4").split(",")
BLENDER_GPUS = os.environ.get("RAEA_FARM_BLENDER_GPUS", "L40S,RTX-PRO-6000,L4").split(",")
# Modal Team's GPU limit is 50 for the workspace, and each GPU function (raea's, Blender's) has this cap: 24 each.
# At Starter's 10, round 44 (12-07) queued a Dutch cut's 31 SIGILL'd parts behind the other cuts' for minutes
GPUS = int(os.environ.get("RAEA_FARM_GPUS", "24"))
# one job's GPUs unless it asks for more: a 1,150-frame cut took all 10 (each drawing 10-20 s), so every other render in
# the workspace queued behind it with nothing said (11-30, StreetTalk's three agents); 4 lets two or three render at once
# 8 since 12-07 (Team's 24 GPUs a function): a 3D job's parts no longer queue behind a cap set for Starter's 10
JOB_GPUS = int(os.environ.get("RAEA_FARM_JOB_GPUS", "8"))
# the containers with no GPU a job's video with no 3D is drawn on at once (raea_cpu_run), and the farm's in all: no
# workspace limit holds these back as it does GPUs
# 32 since 12-01: at 8, a 34 s ad's 16 parts ran two after another on each container, 53 s of a 104 s render, and
# at 16 a 35 s one still drew for 73 s beside another job; the containers' seconds, and so the bill, are the same
# Not 48 (12-07, round 46): with three projects' cuts out at once, about 190 containers started together, and each run's
# raea start and end (the bundle, the fonts, each full-size take opened and read on from its keyframe, all off the
# volume) went from 28-34 s to 58-80 s against 10 s of its own frames. The slowest run rose from 55-66 s to 88 s, the
# keys read in 25-33 s instead of 8-10, and the first stops came later (Dutch 13.0 min, was 10.0). A run's start is
# paid per run, and runs contend, so more of them is slower
JOB_CPUS = int(os.environ.get("RAEA_FARM_JOB_CPUS", "32"))
# 800 since 12-07: a round of three street-interview projects asks for 576 at once (18 cuts of 32 parts). At 200 (Modal
# Starter's 250 in all) round 44's Dutch cuts drew in 147-200 s, their slowest part 46-93 s and the rest waiting for
# containers. Modal Team holds a workspace to 5,000 or more; a part costs the same however many run at once
CPUS = int(os.environ.get("RAEA_FARM_CPUS", "800"))
ROOT = "/farm"
JOBS = f"{ROOT}/jobs"
# finished jobs the sweep moved aside, emptied outside the volume gate (a rename is quick; removing a job's GBs of frames
# under the gate held a box's download past Modal's 150 s)
TRASH = f"{ROOT}/trash"

image = (
    modal.Image.from_registry("debian:trixie-slim", add_python="3.12")
    .apt_install(
        "ca-certificates", "curl", "xz-utils", "zstd", "procps", "ffmpeg",
        "libasound2t64", "libfontconfig1", "fonts-noto-color-emoji", "libvulkan1", "mesa-vulkan-drivers", "vulkan-tools",
        "libxext6", "libx11-6", "libgl1", "libegl1",
        "libxi6", "libxxf86vm1", "libxfixes3", "libxrender1", "libxkbcommon0", "libsm6", "libice6",
    )
    .run_commands(
        f"set -e; f=raea-{RAEA}-linux-x86_64.tar.gz; u=https://github.com/shinyobjectz/raea/releases/download/v{RAEA}; "
        "cd /tmp && curl -fsSL -o $f $u/$f && curl -fsSL -o $f.sha256 $u/$f.sha256 && sha256sum -c $f.sha256 "
        "&& mkdir -p /opt/raea && tar -xzf $f -C /opt/raea --strip-components=1 && rm -f $f $f.sha256 "
        "&& ln -s /opt/raea/bin/raea /usr/local/bin/raea && raea --version",
        f"set -e; v={BLENDER}; curl -fsSL https://download.blender.org/release/Blender${{v%.*}}/blender-$v-linux-x64.tar.xz "
        "| tar -xJ -C /opt && ln -s /opt/blender-$v-linux-x64/blender /usr/local/bin/blender && blender -b --version | head -1",
    )
    # what this image holds, for the containers: /v1/health says it, and the module agrees with the deploy that built it
    .env({"RAEA_VERSION": RAEA})
    .pip_install("fastapi[standard]==0.121.2")
    # OpenCV's YuNet face detector (232 KB, CPU), for /v1/scene's faces: a box has no vision backend of its own
    # (raea-perceive isn't in raea's Linux build), so a face cut by a 9:16 crop went unseen
    .pip_install("opencv-python-headless==4.11.0.86", "numpy<2.3")
    .run_commands(
        "set -e; curl -fsSL -o /opt/yunet.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/"
        "face_detection_yunet/face_detection_yunet_2023mar.onnx "
        "&& echo '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4  /opt/yunet.onnx' | sha256sum -c"
    )
    # /v1/scene (11-29): what's in a frame, for raea goal check's frames and place packs (farm_scene.py): people as a
    # mask, COCO's things, words in the shot, beside YuNet's faces. Three more of OpenCV's zoo, Apache-2.0, on the CPU
    .run_commands(
        "set -e; z=https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models; "
        "curl -fsSL -o /opt/pphumanseg.onnx $z/human_segmentation_pphumanseg/human_segmentation_pphumanseg_2023mar.onnx; "
        "curl -fsSL -o /opt/yolox_s.onnx $z/object_detection_yolox/object_detection_yolox_2022nov.onnx; "
        "curl -fsSL -o /opt/ppocr_det.onnx $z/text_detection_ppocr/text_detection_en_ppocrv3_2023may.onnx; "
        "printf '%s  %s\\n' 552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24 /opt/pphumanseg.onnx "
        "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063 /opt/yolox_s.onnx "
        "03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587 /opt/ppocr_det.onnx | sha256sum -c"
    )
    # /v1/scene's texts (11-30): RapidOCR's PP-OCRv4 reads each line of text in a frame, for raea goal check's captions
    # pack (what an export shows, held to what it says). Apache-2.0; its ONNX models ship in the wheel
    .pip_install("rapidocr_onnxruntime==1.4.4")
    .add_local_file(os.path.join(CLOUD, "image", "nvidia_icd.json"), "/usr/share/vulkan/icd.d/nvidia_icd.json", copy=True)
    # RAEA_GOAL_RENDER 0: a render here ends without raea goal check's render moment, which the box that sent it runs
    # on the export it gets back (server/offload.ts), beside the project's brief.ts
    .env({"WGPU_BACKEND": "vulkan", "NVIDIA_DRIVER_CAPABILITIES": "all", "RAEA_CLIP_CHECK": "0", "RAEA_AUDIO_MUTE": "1", "RAEA_GOAL_RENDER": "0",
          # every font family a cut names, fetched from Google Fonts by name the first time and cached (raea-sys-fonts
          # google.rs), not only those a composition loadFont()s: a box's cuts name the brand kit's families (Inter,
          # Nunito, Roboto Slab), which drew in DejaVu Sans with font-missing on every cut (12-06, Shane: "can't it
          # download fonts as needed")
          "RAEA_PAGE_GOOGLE_FONTS": "1",
          "RAEA_MODELS": "/models/raea", "RAEA_FEED_MODELS": "/models/feed", "RAEA_LIBRARY_MODELS": "/models/library",
          # a render's sound pass, for a sound its project's store doesn't have yet: TokenSynth as
          # deploy/modal/tokensynth.py installs it, its notes on the GPU (CR25); a model the volume doesn't have fails
          # the job at once instead of installing it on a GPU's clock
          "RAEA_TOKENSYNTH": "/models/tokensynth", "RAEA_TOKENSYNTH_DEVICE": "cuda", "RAEA_AUDIO_AUTOSETUP": "0",
          # Stable Audio Open small on ONNX Runtime with CUDA, as deploy/modal/sao.py installs it (CR25)
          "RAEA_SAO": "/models/sao",
          # a video's runs encoded by the ffmpeg CLI's libx264 at the quality's CRF (master 11), not openh264 at a
          # bitrate: openh264's near-blacks stepped into blocks even at master's 37.7 Mbps, raea check's blotching
          # failed every Dutch cut, and its agent re-encoded each one with x264 after the render (11-30)
          "RAEA_MEDIA": "ffmpeg"})
    # a test farm's own raea (deploy/modal/build.py: an engine change built into the volume, timed here before a release
    # carries it): RAEA_FARM_BUILD=NAME at the deploy. The live farm has none, and runs the release above
    .env({"RAEA_FARM_BUILD": os.environ.get("RAEA_FARM_BUILD", "")})
    # 3D drawn on the GPUs (farm_plan.THREE_D_ON_GPU): only with a raea that has the NVIDIA depth fix
    .env({"RAEA_FARM_3D_GPU": os.environ.get("RAEA_FARM_3D_GPU", "")})
)
# raea's SDK files the box image overlays on the release (image/sdk-overlay, deploy/fly/Dockerfile), here too: the farm
# bundles each composition it's sent with its own SDK, so the box's zone-aware <Region> never reached a render (12-05,
# run 17: titles through <Title> still landed at y=154, inside the app's top 220 px). Only while the release lacks them
OVERLAY = os.path.join(CLOUD, "image", "sdk-overlay")
if os.path.isdir(os.path.join(OVERLAY, "video")):
    image = image.add_local_dir(OVERLAY, "/opt/sdk-overlay", copy=True).run_commands(
        "set -e; S=/opt/raea/share/raea/sdk; O=/opt/sdk-overlay; if [ ! -f $S/video/src/zones.ts ]; then "
        "cp $O/video/src/captions.tsx $O/video/src/index.ts $O/video/src/region.tsx $O/video/src/zones.ts "
        "$O/video/src/registry.tsx $S/video/src/ && cp $O/video/package.json $S/video/package.json && "
        "cp $O/raea/src/index.tsx $S/raea/src/index.tsx && echo 'overlay: zones'; fi"
    )
    # the floor pack, always: a farm run's after-render check read the release's, whose fallback to `raea check`
    # measured again inside itself, 28-80 s of every 40-88 s run (12-07, round 46; raea #402 fixed the overlay's)
    if os.path.isfile(os.path.join(OVERLAY, "goal", "src", "packs", "floor.ts")):
        image = image.run_commands("cp /opt/sdk-overlay/goal/src/packs/floor.ts /opt/raea/share/raea/sdk/goal/src/packs/floor.ts && echo 'overlay: floor'")
    # with the media.ts its floor.ts reads its black stretches from (decode, 12-08)
    if os.path.isfile(os.path.join(OVERLAY, "goal", "src", "media.ts")):
        image = image.run_commands("cp /opt/sdk-overlay/goal/src/media.ts /opt/raea/share/raea/sdk/goal/src/media.ts && echo 'overlay: media'")
# a test farm's build (RAEA_FARM_BUILD) in the image itself, copied from the volume as the image is built: run from the
# volume, its 733 MB raea was read a page at a time over the network by every container, and when a cut's 32 runs
# started at once each one's page took 20-35 s to open where a warm container's took 1 s (12-08, round 68's startup
# marks: bundling 3.5-10 s, the page 20-35 s, the compositing 14-24 s, against 0.1, 0.7-1.3 and 2.6-5 s warm)
FARM_BUILD = os.environ.get("RAEA_FARM_BUILD", "")
BUILT = "/opt/raea-build"


def take_build():
    shutil.copytree(f"{ROOT}/builds/{os.environ['RAEA_FARM_BUILD']}", BUILT, symlinks=True)
    print(f"raea farm: build {os.environ['RAEA_FARM_BUILD']} in the image: {sorted(os.listdir(BUILT))}")


# the farm's own modules: copied in before the build's step when there is one, since that step imports this module and
# its reserved() reads farm_plan; else added last, without a copy (and so no build step after them)
SOURCES = ("farm_gate", "farm_plan", "farm_media", "prices", "farm_scene", "farm_keys", "farm_proxy", "farm_words")
if FARM_BUILD:
    image = image.add_local_python_source(*SOURCES, copy=True).run_function(take_build, volumes={ROOT: modal.Volume.from_name("raea-farm", version=2)})
else:
    image = image.add_local_python_source(*SOURCES)

app = modal.App(os.environ.get("RAEA_FARM_APP", "raea-farm"), image=image)
# a finished job's packing and its removal: tar and zstd on the volume, and none of raea, Vulkan or Blender. On the
# farm's own image a cold pack_out took 21 s to answer where a warm one took 5.6 s and its reload and tar 1.5 s
# (12-08, round 70: Dutch's 100 MB cuts reached the box 13-84 s after their job ended, the box waiting 12-32 s for
# the first byte). Its modules and RAEA_VERSION too: this file imports them, and reads the version, in every container
SMALL = modal.Image.debian_slim(python_version="3.12").apt_install("zstd").env({"RAEA_VERSION": RAEA}).add_local_python_source(*SOURCES)
vol = modal.Volume.from_name("raea-farm", create_if_missing=True, version=2)
# raea's Linux models (deploy/modal/models.sh), read where raea looks for them
models = modal.Volume.from_name("raea-models", create_if_missing=True, version=2)
logs = modal.Dict.from_name("raea-farm-logs", create_if_missing=True)
# the farm's token (RAEA_CLOUD_TOKEN), its own: a CPU box names it as RAEA_CLOUD_GPU_TOKEN
secret = modal.Secret.from_name(os.environ.get("RAEA_FARM_SECRET", "raea-farm"))
# GROQ_API_KEY: /v1/words is Whisper large-v3 on Groq and nothing else (12-06, Shane: "in the cloud we ONLY use groq
# whisper ONLY"). Parakeet on Modal (raea-words) was tried first from 12-03; on 12-06 its aligner stalled for every
# take of a StreetTalk round, the box's calls timed out, and no run could cut
groq_secret = modal.Secret.from_name(os.environ.get("RAEA_FARM_GROQ_SECRET", "raea-farm-groq"))
GROQ_WHISPER = os.environ.get("RAEA_GROQ_WHISPER", "whisper-large-v3")
# a CPU render (the coordinator's sound pass) on lavapipe, with EGL's vendors hidden (docs/cloud.feature CL13)
# lavapipe's shaders compiled for at most AVX2, never AVX-512 (GALLIUM_OVERRIDE_CPU_CAPS): LLVM before 22 miscompiles
# them on AVX-512 hosts it tunes as Zen 4/5 (ymm16-31 in VEX-encoded instructions; llvm-project #169009, mesa#16702;
# trixie's Mesa is built with LLVM 19). And on AMD family 25 model 1 (Zen 3, EPYC Milan) under Modal's gVisor, its AVX
# code dies of SIGILL every time, printing nothing, while SSE4.1 draws the same frames (12-06, round 42: 10-30 of a
# Dutch cut's 32 parts; each one drew again on the same container with sse4.1, and failed with avx, 128-bit vectors or
# no cap at all). SSE4.1 draws there but is no answer: without F16C lavapipe has no 16-bit floats, so wgpu gives its
# shaders no unpack2x16float and Vello's page shader won't compile, and every page drew black (12-07, raea-farm-m: a
# Dutch cut black from 22 s, its parts all "drawn"). So lavapipe draws at AVX, and a host it can't draw on refuses its
# CPU runs at once (they go to a GPU, farm_plan._landed) and draws a GPU container's soft frames on the GPU itself
def cpu_id():
    """(vendor, family, model, flags) of this container's CPU, from its first /proc/cpuinfo entry"""
    try:
        info = open("/proc/cpuinfo").read().split("\n\n")[0]
    except OSError:
        return "", "", "", []
    get = lambda k: next((l.split(":", 1)[1].strip() for l in info.splitlines() if l.startswith(k)), "")
    return get("vendor_id"), get("cpu family"), get("model"), get("flags").split()



def cpu_key(cpu=None):
    """a folder name for this kind of CPU: vendor, family, model and its flags (what LLVM tunes a shader for), so code
    compiled on one kind of host is never read on another"""
    vendor, family, model, flags = cpu or cpu_id()
    if not vendor:
        return "unknown"
    return f"{vendor}-{family}-{model}-{hashlib.sha1(' '.join(sorted(flags)).encode()).hexdigest()[:8]}"

# hosts whose CPU runs are refused before they start: none. Zen 3 (AMD family 25 model 1) dies of SIGILL at AVX on some
# hosts only (round 42: 3-4 of a cut's 32 parts), and under load nearly every CPU container is one: refused, 30-32 of
# each Dutch cut's 32 parts went to the 10 GPUs and a cut took 189-384 s (12-07, round 43). A run that dies of SIGILL
# goes to a GPU (farm_plan._landed), and one lavapipe drew black is a failure too (lavapipe_failed)
NO_LAVAPIPE = set()


def lavapipe_here(cpu=None):
    """whether lavapipe can draw raea on this container's CPU"""
    vendor, family, model, _ = cpu or cpu_id()
    return (vendor, family, model) not in NO_LAVAPIPE


LAVAPIPE = lavapipe_here()
CPU_ENV = {"VK_DRIVER_FILES": "/usr/share/vulkan/icd.d/lvp_icd.json", "__EGL_VENDOR_LIBRARY_DIRS": "/nonexistent", "GALLIUM_OVERRIDE_CPU_CAPS": "avx"}
# what lavapipe says when a shader it was given won't compile (the frame is "drawn", black: above), and what raea says
# of a frame that came out black where its page shows something (12-07, raea-farm-m: a Dutch cut's first 36 frames,
# drawn on a CPU host that isn't Zen 3, came back black with this warning and the run "drawn")
SHADER_FAILED = re.compile(r"Shader requires capability|ShaderModule with '[^']*' label is invalid")
DREW_BLACK = re.compile(r"drew all black on two draws, though the page shows")


def lavapipe_failed(code, out, env):
    """a run lavapipe drew black (a shader that wouldn't compile here, or frames raea says came out black while its page
    shows something) as a failure, so it draws again on a GPU: (code, out)"""
    if code or not (env and env.get("VK_DRIVER_FILES")):
        return code, out
    if SHADER_FAILED.search(out or ""):
        return 76, f"lavapipe couldn't compile a shader on {HOST_CPU}, so its frames came out black\n{out}"
    if DREW_BLACK.search(out or ""):
        return 77, f"lavapipe drew frames black on {HOST_CPU} where the page shows something\n{out}"
    return code, out


def refused(probe=False, frames=None, first=0):
    """a CPU run on a host lavapipe can't draw on, refused before it starts, so it goes to a GPU"""
    out = f"lavapipe can't draw raea on {HOST_CPU} (farm.py NO_LAVAPIPE): refused here so it draws on a GPU"
    return {"code": 75, "out": out, "s": 0.0, "frames": len(frames or []), "first": first, "kind": "CPU", "manifest": None, "seg": None, "sigill": None,
            **({"length": None, "fps": None, "w": None, "h": None} if probe else {}), **life()}


# NVIDIA's shader cache and Cycles' kernels on the farm's volume, so a GPU's start reuses what an earlier one compiled
CACHES = {"__GL_SHADER_DISK_CACHE": "1", "__GL_SHADER_DISK_CACHE_PATH": f"{ROOT}/cache/nvidia", "__GL_SHADER_DISK_CACHE_SKIP_CLEANUP": "1",
          "__GL_SHADER_DISK_CACHE_SIZE": str(4 << 30), "XDG_CACHE_HOME": f"{ROOT}/cache/xdg",
          # lavapipe's compiled shaders, one file each, so every container's commit adds its own and none overwrites
          # another's. Its default, one database file under XDG_CACHE_HOME, every part's container rewrote at once, and
          # the volume kept one copy from 11-30: a new CPU container compiled Vello's shaders again as it opened the page,
          # 17-26 s of a part's 22-28 s start against 3-4 s from the cache (12-08, round 70: Dutch's 32-part cuts, each
          # one's slowest run opening the page 14-23 s after its settings arrived). One folder for each kind of CPU
          # (cpu_key): lavapipe's own key is the same on every host under GALLIUM_OVERRIDE_CPU_CAPS, but LLVM still tunes
          # a shader for the CPU it compiles on, so a Zen 4 or Intel host's shaders hold GFNI (vgf2p8affineqb), and a Zen 3
          # host that read them from the shared folder died of SIGILL on its first frame (12-08, round 74: 29-56 crashed
          # runs a Dutch cut; the same cut drew on Zen 3 with no cache, and crashed once Intel and Zen 5 had filled it)
          "MESA_SHADER_CACHE_DIR": f"{ROOT}/cache/mesa-cpu/{cpu_key()}", "MESA_DISK_CACHE_MULTI_FILE": "1", "MESA_SHADER_CACHE_MAX_SIZE": "1G",
          # but a composition's bundle on this container's own disk (12-05, Dutch run 6: a job's 32 parts each missed the
          # shared cache at once, wrote the same file and committed it, and parts that read it mid-commit got zeros:
          # "bundle.js: String contained internal null bytes", up to 23 of a cut's 32 parts sent back to the 10 GPUs)
          "RAEA_BUNDLE_CACHE": "/tmp/raea-bundles"}


# the scene reader's models, loaded once a container (/v1/scene)
SCENE = None
# one reading at a time a container: the models aren't safe to run from two threads
SCENE_LOCK = threading.Lock()

# when this container's Python started, for the job's bill (farm_plan.Bill)
BOOTED = time.time()


# what this container's last run used: cores busy on average (its processes' CPU time over the run's time) and the
# biggest of them at its peak, for the job's last line (farm_plan.Bill), so what a GPU container reserves
# (farm_plan.RESERVED) is held against what renders take (11-29: CPU and memory were 65% on top of the farm's GPU bill)
USED = {}


def host_cpu():
    """this container's CPU as the job's log names it: its vendor, family and model (under gVisor every model name is
    "unknown"), its widest vector set, and the lavapipe cap it draws with (12-06: which hosts die of SIGILL)"""
    vendor, family, model, flags = cpu_id()
    if not vendor:
        return ""
    wide = "AVX-512" if "avx512f" in flags else "AVX2" if "avx2" in flags else "no AVX2"
    return f"{vendor.replace('Authentic', '').replace('Genuine', '')} family {family} model {model}, {wide}{'' if lavapipe_here((vendor, family, model, flags)) else ', no lavapipe'}"


HOST_CPU = host_cpu()


def life():
    return {"task": os.environ.get("MODAL_TASK_ID", ""), "boot": BOOTED, "end": time.time(), "cpu": HOST_CPU, **USED}


def run(cmd, cwd=None, env=None, timeout=6 * 3600):
    t = time.time()
    for d in (CACHES["__GL_SHADER_DISK_CACHE_PATH"], CACHES["XDG_CACHE_HOME"], CACHES["MESA_SHADER_CACHE_DIR"], CACHES["RAEA_BUNDLE_CACHE"]):
        os.makedirs(d, exist_ok=True)
    build = os.environ.get("RAEA_FARM_BUILD")
    if build and cmd[0] == "raea":
        # the build's raea, with the release's own files as its home
        cmd, env = [built_raea(build), *cmd[1:]], {"RAEA_HOME": "/opt/raea/share/raea", **(env or {})}
    u0 = resource.getrusage(resource.RUSAGE_CHILDREN)
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, env={**os.environ, "HOME": "/tmp/home", **CACHES, **(env or {})}, timeout=timeout)
    u1, s = resource.getrusage(resource.RUSAGE_CHILDREN), time.time() - t
    USED.update(cores=round((u1.ru_utime + u1.ru_stime - u0.ru_utime - u0.ru_stime) / max(s, 0.001), 2), peak_mb=round(u1.ru_maxrss / 1024))
    return r.returncode, r.stdout + r.stderr, s


def unread(args):
    """the job folder's top folders its command never writes, left out of its snapshots: .git always, and a render's
    footage/ (12-07: of a Dutch cut's 308 files, 134 were its footage and 59 its .git, and listing the folder took 2.7 s
    as the job began and 5.5 s as it ended; `raea words` writes its words beside the footage, so it keeps footage/)"""
    out = {".git"}
    if args[:1] == ["render"] and not any(a.startswith("footage") for a in args):
        out.add("footage")
    return out


def snapshot(d, skip=frozenset()):
    # each file's stat is a trip to the volume (about 19 ms): one after another, 511 files took 9.7 s at each end of
    # every job, drawn or not (12-01). Asked 32 at once
    from concurrent.futures import ThreadPoolExecutor

    paths = []
    for base, dirs, files in os.walk(d):
        if base == d:
            dirs[:] = [x for x in dirs if x not in skip]
        paths += [os.path.join(base, f) for f in files]

    def one(p):
        try:
            s = os.stat(p)
        except OSError:  # a link that points nowhere here (a box's kits/ link to its cache): not a file of the job's
            return None
        return os.path.relpath(p, d), f"{s.st_size}:{s.st_mtime_ns}"

    with ThreadPoolExecutor(32) as pool:
        return dict(x for x in pool.map(one, paths) if x)


class Log:
    """The job's output for GET /v1/jobs/ID: the coordinator is its only writer."""

    def __init__(self, id):
        self.id, self.lines = id, []

    def __call__(self, text, err=False):
        self.lines.append({"err" if err else "out": text if text.endswith("\n") else text + "\n"})
        logs[self.id] = self.lines

    def end(self, code):
        logs[f"{self.id}:exit"] = code


# a GPU stays up this long after its last run, billed (farm_plan.SCALEDOWN): at 60 s, the farm's jobs of 11-17 billed
# about five times their GPUs' working seconds
SCALEDOWN = 2
# a container with no GPU stays up this long: an agent renders its cuts one after another and each again after an
# edit, and at 2 s every render's containers started cold, about 20 s of a 54 s draw (12-01). A minute of 16 idle ones
# is about $0.06, which a job's own bill (farm_plan.Bill) leaves out: the next job may be the one that uses it. 180 since
# 12-03: an agent renders all its cuts at once, then each one its fix touched a minute or two later, and every one of
# those started cold at 60 (Shane: "no workflow should take more than 20 minutes")
# 300 since 12-06: an agent's passes over its cuts came about four minutes apart, so each pass started its containers cold
CPU_SCALEDOWN = 300


def on(gpus, job):
    import sys

    if HERE not in sys.path:  # at a deploy this file is loaded by path; in a container the image carries the module
        sys.path.insert(0, HERE)
    import farm_plan

    cpu, gib = farm_plan.RESERVED[job]
    return dict(gpu=gpus, cpu=cpu, memory=gib * 1024, volumes={ROOT: vol, "/models": models}, timeout=6 * 3600, max_containers=GPUS, scaledown_window=SCALEDOWN)


def reserved(job):
    import sys

    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    import farm_plan

    return farm_plan.RESERVED[job]


farm_cpu = reserved("cpu")


def built_raea(build):
    """a farm build's raea: the image's copy (take_build), else the volume's"""
    here = f"{BUILT}/raea"
    return here if os.path.isfile(here) else f"{ROOT}/builds/{build}/raea"


def raea_path():
    """The raea a job runs: a test farm's build (RAEA_FARM_BUILD), else the release in the image"""
    build = os.environ.get("RAEA_FARM_BUILD")
    return built_raea(build) if build else shutil.which("raea") or "/usr/local/bin/raea"


def kind():
    """This container's GPU by its price list name (prices.py), for the planner's estimate; "CPU" with none."""
    import prices

    try:
        name = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout
    except FileNotFoundError:
        return "CPU"
    # a GPU whose name isn't in the price list is still a GPU ("", which the planner prices as its fallback GPU): 11-30,
    # `or "CPU"` here priced one of a GPU job's containers as a CPU's
    return prices.kind_of(name)


def work_ms(out):
    """What raea's own clocks (RAEA_TIMES) say a run's frames took in all, ms: React, the page recorded and collected,
    and raea-render's pass (the clips read, the draw, the encode). None when the run didn't say."""
    a = re.search(r"raea times: react (\d+) ms, page recorded and submitted (\d+) ms, page collected and stored (\d+) ms", out)
    b = re.search(r"raea times: raea-render's render[^\n]*? (\d+) ms", out)
    return sum(map(int, a.groups())) + int(b.group(1)) if a and b else None


@app.function(**on(RAEA_GPUS, "raea"))
def raea_run(id: str, args: list[str], frames: list[int] | None = None, first: int = 0, probe: bool = False, video: bool = False, nv: bool = False) -> dict:
    """raea ARGS in the job's folder. With `frames`: those frames to the job's frames/ folder, from frame `first` on,
    as one H.264 run (frames/run-FIRST.mp4, joined by the coordinator without encoding again) when `video`, else PNGs.
    With `probe`: frame 0 and the piece's length, size and rate (its manifest). One function for all three, so the
    container that rendered frame 0 is warm for the next run. With `nv` (a piece with 3D in it, which keeps its GPU):
    NVIDIA's encoder and decoder in place of libx264 and ffmpeg's own (RAEA_NV, CR34)."""
    import farm_plan

    # NVIDIA's driver draws 3D depth wrong (farm_plan.THREE_D_ON_GPU): what a GPU container still draws (frame 0, stills,
    # a run sent back, a render run whole) is drawn by lavapipe, its encoder and decoder still NVIDIA's. Only a render:
    # another raea command run whole here keeps the GPU for what it computes
    soft = not farm_plan.THREE_D_ON_GPU and args[:1] == ["render"] and LAVAPIPE
    env = {**(CPU_ENV if soft else {}), **({"RAEA_NV": "1"} if nv else {})}
    return raea_frames(id, args, frames, first, probe, video, env or None)


@app.function(cpu=farm_cpu[0], memory=farm_cpu[1] * 1024, volumes={ROOT: vol, "/models": models}, timeout=6 * 3600, max_containers=CPUS, scaledown_window=CPU_SCALEDOWN)
def raea_cpu_run(id: str, args: list[str], frames: list[int] | None = None, first: int = 0, probe: bool = False, video: bool = False, nv: bool = False) -> dict:
    """raea_run on a container with no GPU (lavapipe draws), for a video with no 3D in it: the planner sends those
    here after frame 0 (farm_plan.raea_render), and a run that fails here or has 3D in it goes back to a GPU."""
    global LAVAPIPE
    if not LAVAPIPE:
        return refused(probe, frames, first)
    r = raea_frames(id, args, frames, first, probe, video, CPU_ENV)
    if r.get("code") == -4:
        # this host's lavapipe dies of SIGILL every time it draws (Zen 3 under gVisor, farm-parts-volume-sigill): it
        # takes no more runs, so the coordinator's retry on another CPU container can't land here (12-07, round 57: a
        # Body Shop cut's crashed runs all went to the GPUs, and its pass took 435 s)
        LAVAPIPE = False
        try:
            modal.experimental.stop_fetching_inputs()
        except Exception:
            pass
    return r


@app.function(cpu=8, memory=8 * 1024, volumes={ROOT: vol}, timeout=3600, max_containers=CPUS, scaledown_window=SCALEDOWN)
def raea_proxy(src: str, dest: str, w: int, h: int, matrix: str) -> dict:
    """One clip's copy at the size a job draws it (farm_proxy.py), written beside the others and kept by hash"""
    import farm_proxy

    vol.reload()
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    part = f"{dest}.part-{uuid.uuid4().hex[:8]}{os.path.splitext(dest)[1]}"
    code, out, s = run(farm_proxy.command(src, part, w, h, matrix))
    if not code:
        os.replace(part, dest)
        vol.commit()
    elif os.path.exists(part):
        os.remove(part)
    return {"code": code, "out": out[-1000:], "s": s}


def stills_run(args, frames, first, work, env, seg, man):
    """A video run drawn as stills and encoded: the run's frames from `first` (its warm-up ones dropped) at the piece's
    rate (its manifest's, else 30)"""
    import farm_plan

    tmp = f"/tmp/{uuid.uuid4().hex}"
    code, out, s = run(["raea", *args, "--at", ",".join(map(str, frames)), "-o", tmp, "--manifest", man], cwd=work, env=env)
    made = sorted(n for n in os.listdir(tmp) if re.fullmatch(r"frame-\d+\.png", n)) if os.path.isdir(tmp) else []
    if code or len(made) != len(frames):
        return code or 1, out + f"\n{len(made)} of {len(frames)} stills drawn", s
    kept = f"{tmp}/kept"
    os.makedirs(kept)
    n = 0
    for i, name in enumerate(made):
        if frames[i] >= first:
            os.replace(os.path.join(tmp, name), f"{kept}/frame-{n:05d}.png")
            n += 1
    try:
        fps = float(json.load(open(man)).get("fps") or 30)
    except Exception:
        fps = 30.0
    c, o, _ = farm_plan.encode(kept, seg, fps, None, run, start=0, frames=n)
    shutil.rmtree(tmp, ignore_errors=True)
    return c, out + o, s


def _sha(path):
    import hashlib
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


# a job's folder handed to its runs by value (12-08, round 65): a run on a warm container couldn't see the job's `ready`
# mark until it reloaded the volume (17-39 s of a Dutch cut's runs, 32 runs a cut), and the coordinator's commit of the
# mark took 13-89 s with a round's cuts at once, while the folder itself is 3-5 MB of code, words and links into the
# media cache. The coordinator copies it to its own disk at here(id), reads the keys there, and puts the copy and its
# bundles in this Dict; each run writes it out at the same path (raea keys a bundle by the folder's absolute paths and
# times), so the bundle hits and nothing waits on the volume but the media the links reach
folders = modal.Dict.from_name("raea-farm-folders", create_if_missing=True)
# (not HERE: that is this file's own folder, which on() and reserved() put on sys.path)
JOBS_HERE = "/tmp/raea-jobs"
# a folder bigger than this goes the old way: its runs reload the volume and read it there
FOLDER_MOST = 48 << 20
# a file bigger than this stays on the volume, and the copy holds a link to it
BIG_FILE = 16 << 20
# why a job's folder went by the volume instead, for its log (12-08, round 66: every Dutch cut went the old way, unsaid)
WHY = {}


def here(id):
    return f"{JOBS_HERE}/{id}/work"


# when each job began on this container (copy_here): its bundles are the ones raea wrote since (own_bundles)
BEGAN = {}


def own_bundles(id):
    """the .js bundles in this container's cache written since the job began here, and any over an hour old removed.
    raea keys a bundle by its folder's paths, which hold the job's id, so an earlier job's bundle is never this one's.
    12-08, round 87: a warm coordinator handed each job every earlier job's bundles too (its cache was never pruned),
    all 32 runs of a cut took them from the Dict, and the Dict's 5 Gbps ran out with a round's cuts at once"""
    src, now = CACHES["RAEA_BUNDLE_CACHE"], time.time()
    if not os.path.isdir(src):
        return []
    since, out = BEGAN.get(id, 0) - 2, []
    for n in sorted(os.listdir(src)):
        p = f"{src}/{n}"
        if not (n.endswith(".js") and os.path.isfile(p)):
            continue
        at = os.path.getmtime(p)
        if now - at > 3600:
            try:
                os.remove(p)
            except OSError:
                pass
        elif at >= since:
            out.append(n)
    return out


def copy_here(id):
    """the job's folder on this container's own disk at here(id): every file but .git's and out/'s, a link as the same
    link, a file over BIG_FILE as a link to it on the volume. None when it's over FOLDER_MOST (here(id) removed)"""
    from concurrent.futures import ThreadPoolExecutor

    BEGAN[id] = time.time()

    src, dest = f"{JOBS}/{id}/work", here(id)
    if os.path.isdir(dest):
        shutil.rmtree(dest)
    todo = []
    for base, dirs, files in os.walk(src):
        rel = os.path.relpath(base, src)
        if rel == ".":
            dirs[:] = [d for d in dirs if d not in (".git", "out")]
        os.makedirs(os.path.normpath(os.path.join(dest, rel)), exist_ok=True)
        for d in [d for d in dirs if os.path.islink(os.path.join(base, d))]:
            dirs.remove(d)
            files.append(d)
        todo += [(os.path.join(base, f), os.path.normpath(os.path.join(dest, rel, f))) for f in files]
    os.makedirs(f"{dest}/out", exist_ok=True)

    # each file a trip to the volume (about 19 ms): 32 at once, as snapshot() lists them
    def one(pq):
        p, q = pq
        if os.path.islink(p):
            os.symlink(os.readlink(p), q)
            return 0
        if os.path.getsize(p) > BIG_FILE:
            os.symlink(p, q)
            return 0
        shutil.copy2(p, q)
        return os.path.getsize(q)

    with ThreadPoolExecutor(32) as pool:
        sizes = list(pool.map(one, todo))
    total = sum(sizes)
    if total > FOLDER_MOST:
        big = sorted(zip(sizes, (os.path.relpath(p, src) for p, _ in todo)), reverse=True)[:3]
        WHY[id] = f"its folder copied is {total / 1e6:.0f} MB, over {FOLDER_MOST >> 20} MB (most: {', '.join(f'{r} {n / 1e6:.1f} MB' for n, r in big)})"
        shutil.rmtree(dest)
        return None
    return dest


def hand_on(id):
    """here(id) as it is now (its keys read, its clips pointed at their copies) and the bundles it was read with, put
    where the job's runs take them (took_folder): False when there's no copy here, or the Dict refused it"""
    dest = here(id)
    if not os.path.isdir(dest):
        return WHY.pop(id, "its folder wasn't copied here")
    entries = []
    for base, dirs, files in os.walk(dest):
        rel = os.path.relpath(base, dest)
        entries.append((rel, "dir", None, None))
        for d in [d for d in dirs if os.path.islink(os.path.join(base, d))]:
            dirs.remove(d)
            files.append(d)
        for f in files:
            p, r = os.path.join(base, f), os.path.normpath(os.path.join(rel, f))
            if os.path.islink(p):
                # whether it reached a file here: a run checks only those (a box's kits/ link reaches nothing anywhere)
                entries.append((r, "link", os.readlink(p), os.path.exists(p)))
            else:
                with open(p, "rb") as fh:
                    entries.append((r, "file", fh.read(), os.stat(p).st_mtime_ns))
    bundles = {}
    src = CACHES["RAEA_BUNDLE_CACHE"]
    for n in own_bundles(id):
        with open(f"{src}/{n}", "rb") as fh:
            bundles[n] = fh.read()
    try:
        folders[id] = {"entries": entries, "bundles": bundles}
    except Exception as e:
        return f"the Dict refused its {sum(len(b) for _, k, b, _ in entries if k == 'file') / 1e6:.1f} MB folder: {e!r}"[:300]
    return True


def took_folder(id):
    """the job's folder written out at here(id) from what hand_on put (once on a container), its bundles where raea looks
    for them: (path, bundles taken), or (None, None) when the job didn't hand one on"""
    dest = here(id)
    if os.path.exists(f"{JOBS_HERE}/{id}/.whole"):
        return dest, 0
    try:
        v = folders.get(id)
    except Exception:
        v = None
    if not v:
        return None, None
    # what earlier jobs left on this container
    if os.path.isdir(JOBS_HERE):
        for n in os.listdir(JOBS_HERE):
            p = f"{JOBS_HERE}/{n}"
            if n != id and time.time() - os.path.getmtime(p) > 3600:
                shutil.rmtree(p, ignore_errors=True)
    tmp = f"{JOBS_HERE}/{id}/.part-{uuid.uuid4().hex}"
    os.makedirs(f"{JOBS_HERE}/{id}", exist_ok=True)
    with open(f"{JOBS_HERE}/{id}/.reach.json", "w") as fh:
        json.dump([rel for rel, kind_, _, reached in v["entries"] if kind_ == "link" and reached], fh)
    for rel, kind_, body, ns in sorted(v["entries"], key=lambda e: e[1] != "dir"):
        q = os.path.normpath(os.path.join(tmp, rel))
        if kind_ == "dir":
            os.makedirs(q, exist_ok=True)
        elif kind_ == "link":
            os.symlink(body, q)
        else:
            with open(q, "wb") as fh:
                fh.write(body)
            os.utime(q, ns=(ns, ns))
    if os.path.isdir(dest):
        shutil.rmtree(tmp, ignore_errors=True)
    else:
        os.replace(tmp, dest)
    open(f"{JOBS_HERE}/{id}/.whole", "w").close()
    took = 0
    d = CACHES["RAEA_BUNDLE_CACHE"]
    os.makedirs(d, exist_ok=True)
    for n, body in (v.get("bundles") or {}).items():
        if not os.path.exists(f"{d}/{n}"):
            with open(f"{d}/.{n}.part", "wb") as fh:
                fh.write(body)
            os.replace(f"{d}/.{n}.part", f"{d}/{n}")
            took += 1
    return dest, took


def links_reach(dest):
    """every link of the folder that reached a file on the coordinator reaches one on this container's view of the
    volume (a take sent since it mounted doesn't, until it reloads)"""
    from concurrent.futures import ThreadPoolExecutor

    with open(f"{os.path.dirname(dest)}/.reach.json") as fh:
        links = [os.path.join(dest, rel) for rel in json.load(fh)]
    with ThreadPoolExecutor(32) as pool:
        return all(pool.map(os.path.exists, links))


def forget_folder(id):
    shutil.rmtree(f"{JOBS_HERE}/{id}", ignore_errors=True)
    try:
        folders.pop(id)
    except Exception:
        pass


def share_bundle(id):
    """the coordinator's bundles (its keys were read with them) into the job's folder, each with its sha256, committed
    with its ready mark: one writer, before any run reads them. 12-07, round 46: each run on a new container bundled the
    composition again, 17-50 s of a run that drew its frames in 11 s, while a container's second run started in 1.5 s.
    raea keys a bundle by the folder's files (their paths and times) and its own build, so a run hits only reading the
    job's work folder where the coordinator did, and misses (bundling itself) otherwise"""
    handed = hand_on(id)
    if handed is True:
        return True
    src, dest = CACHES["RAEA_BUNDLE_CACHE"], f"{JOBS}/{id}/bundles"
    if not os.path.isdir(src):
        return handed
    os.makedirs(dest, exist_ok=True)
    sums = {}
    for n in own_bundles(id):
        shutil.copyfile(f"{src}/{n}", f"{dest}/{n}")
        sums[n] = _sha(f"{dest}/{n}")
    with open(f"{dest}/sums.json", "w") as f:
        json.dump(sums, f)
    return handed


def took_bundle(id):
    """the job's bundles (share_bundle) onto this container's own disk, where raea looks for them (RAEA_BUNDLE_CACHE):
    each only whole, its sha256 as the coordinator wrote it. A volume read mid-commit came back as zeros once (12-05,
    "bundle.js: String contained internal null bytes"); a bundle that doesn't match is left out, and raea bundles itself"""
    src, dest = f"{JOBS}/{id}/bundles", CACHES["RAEA_BUNDLE_CACHE"]
    try:
        with open(f"{src}/sums.json") as f:
            sums = json.load(f)
    except (OSError, ValueError):
        return None
    os.makedirs(dest, exist_ok=True)
    took = 0
    for n, want in sums.items():
        if os.path.exists(f"{dest}/{n}"):
            continue
        try:
            tmp = f"{dest}/.{n}.part"
            shutil.copyfile(f"{src}/{n}", tmp)
            if _sha(tmp) == want:
                os.replace(tmp, f"{dest}/{n}")
                took += 1
            else:
                os.remove(tmp)
        except OSError:
            pass
    return took


def bundled_here(before):
    """how many bundles raea wrote on this container during a run: 0 when the shared one was a hit"""
    d = CACHES["RAEA_BUNDLE_CACHE"]
    return len([n for n in os.listdir(d) if n.endswith(".js")]) - before if os.path.isdir(d) else None


def raea_frames(id, args, frames=None, first=0, probe=False, video=False, env=None):
    # where a part's time goes besides raea's own frames, said in the job's log (farm_plan._landed): 12-06, a round's
    # 36-frame parts took 20-58 s each while raea drew the same 36 frames in under 10 s on a box, and nothing said where
    began = time.time()
    work = f"{JOBS}/{id}/work"
    # reloaded only while this container can't see the job's `ready` mark (farm_plan.raea_render commits it once all a
    # run reads is on the volume): a new container mounts the volume as it stands, and a run here writes nothing back to
    # it. 12-06, six cuts at once: with every part reloading, a part's reload took 68 s on average, more than its raea run
    local, took = took_folder(id) if video and frames is not None and not probe else (None, None)
    if local and not links_reach(local):
        vol.reload()
        if not links_reach(local):
            local = None
    elif not local and (probe or frames is None or not os.path.exists(f"{JOBS}/{id}/ready")):
        vol.reload()
    reload_s = time.time() - began
    if local:
        work = local
    elif frames is not None and not probe:
        took = took_bundle(id)
    d = CACHES["RAEA_BUNDLE_CACHE"]
    before = len([n for n in os.listdir(d) if n.endswith(".js")]) if os.path.isdir(d) else 0
    if probe:
        code, out, s = run(["raea", *args, "--frame", "0", "-o", "/tmp/probe.png", "--manifest", "/tmp/probe.json"], cwd=work, env=env)
        code, out = lavapipe_failed(code, out, env)
        m = json.load(open("/tmp/probe.json")) if os.path.exists("/tmp/probe.json") else {}
        # what frame 0 brought up to date in the work folder, for the parts after it: a raea before the poteto audit
        # (0.1.17-rc4 and older, what the farm runs until the next release) writes styles.gen.ts there when it's older
        # than the code. Uncommitted, every part's container rewrote it on the volume at once, truncating it under the
        # others, and 14 of a Dutch cut's parts refused with "couldn't bundle edit.tsx: Unterminated string" (12-05,
        # run 19: the cut was lost). A raea that compiles it into each bundle's own folder leaves nothing to commit here
        vol.commit()
        return {"code": code, "out": out[-3000:], "s": s, "length": m.get("length"), "fps": m.get("fps"), "w": m.get("width"), "h": m.get("height"), "kind": kind(), "manifest": m, **life()}
    if frames is None:
        # with the env too (12-06: a one-frame still went this way and NVIDIA still drew it, depth wrong, after #381)
        code, out, s = run(["raea", *args], cwd=work, env=env)
        code, out = lavapipe_failed(code, out, env)
        vol.commit()
        models.commit()  # what raea fetched on first use (RAEA_FEED_MODELS), for every container after
        return {"code": code, "out": out[-4000:], "s": s}
    dest = f"{JOBS}/{id}/frames"
    os.makedirs(dest, exist_ok=True)
    if video:
        seg = f"/tmp/run-{first:05d}.mp4"
        # the run's own manifest (its frames, each sound cut to them): the coordinator joins the runs' into the render's
        # (farm_plan.joined), so a cut's whole edit comes back, not frame 0's alone (11-29, Dutch)
        man = f"/tmp/run-{first:05d}.json"
        code, out, s = run(["raea", *args, "--at", ",".join(map(str, frames)), "-o", seg, "--manifest", man], cwd=work, env={**(env or {}), "RAEA_TIMES": "1", "RAEA_STARTUP_TRACE": f"{time.time() * 1000:.0f}"})
        # a piece whose --at draws only stills (a game's, 12-05: "/tmp/run-00024.mp4: The file extension .mp4 was not
        # recognized as an image format" on every run, and a playable's capture never came back): its frames as stills,
        # encoded here into the run's H.264 part, as a Blender run's are
        if code and "not recognized as an image format" in out:
            code, out, s = stills_run(args, frames, first, work, env, seg, man)
        code, out = lavapipe_failed(code, out, env)
        # the run comes back as bytes with the answer, written into the job's frames by the coordinator
        # (farm_plan.landed_segments), never committed to the volume here: 12-06, six cuts at once (192 parts), a part
        # spent 40 s on average reloading and committing the volume against 1-5 s on a quiet farm, more than its raea run
        body = None
        if os.path.exists(seg):
            with open(seg, "rb") as f:
                body = f.read()
            os.remove(seg)
        ms = re.search(r"([\d.]+) ms a frame", out)
        try:
            m = json.load(open(man))
        except Exception:
            m = None
        return {"code": code, "out": out[-2000:], "s": s, "frames": len(frames), "first": first, "ms": float(ms.group(1)) if ms else None, "work_ms": work_ms(out), "times": [l.strip()[len("raea times: "):] for l in out.splitlines() if l.startswith("raea times: ")][:12], "startup": [re.sub(r"\s+", " ", l.strip()[len("raea startup: "):]).replace(" (gpu -1.0 MB)", "") for l in out.splitlines() if l.startswith("raea startup: ")][:24], "kind": kind(), "manifest": m, "bundle": None if took is None else {"took": took, "made": bundled_here(before)},
                "began": began, "reload_s": reload_s, "seg": body, "sigill": HOST_CPU if code == -4 else None, **life()}
    tmp = f"/tmp/{uuid.uuid4().hex}"
    code, out, s = run(["raea", *args, "--at", ",".join(map(str, frames)), "-o", tmp], cwd=work, env=env)
    code, out = lavapipe_failed(code, out, env)
    # raea names --at's stills in order (frame-00000.png is the first frame asked for), beside its manifest
    made = sorted(n for n in os.listdir(tmp) if re.fullmatch(r"frame-\d+\.png", n)) if os.path.isdir(tmp) else []
    # a frame's time from when the stills were written (raea's stills path doesn't say it), the start excluded
    t = [os.stat(os.path.join(tmp, n)).st_mtime for n in made]
    ms = 1000 * (t[-1] - t[0]) / (len(t) - 1) if len(t) > 1 else None
    # the run's warm-up frames (those before `first`) are dropped
    for i, name in enumerate(made):
        if frames[i] >= first:
            shutil.move(os.path.join(tmp, name), f"{dest}/frame-{frames[i]:05d}.png")
    vol.commit()
    return {"code": code, "out": out[-2000:], "s": s, "frames": len(made), "first": first, "ms": ms, "kind": kind(), **life()}


BLENDER_SETUP = """
import bpy, json, sys
s = bpy.context.scene
a = json.loads(sys.argv[sys.argv.index("--") + 1])
if a.get("samples"): s.cycles.samples = a["samples"]
if s.render.engine == "CYCLES":
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    s.cycles.device = "GPU"
print("RAEA_INFO " + json.dumps({"start": s.frame_start, "end": s.frame_end, "fps": s.render.fps / s.render.fps_base,
    "w": s.render.resolution_x * s.render.resolution_percentage // 100, "h": s.render.resolution_y * s.render.resolution_percentage // 100,
    "engine": s.render.engine, "samples": s.cycles.samples}))
"""


@app.function(**on(BLENDER_GPUS, "blender"))
def blender_run(id: str, blend: str, start: int, end: int, opts: dict) -> dict:
    vol.reload()
    work = f"{JOBS}/{id}/work"
    dest = f"{JOBS}/{id}/frames"
    os.makedirs(dest, exist_ok=True)
    cmd = ["blender", "-b", blend, "--python-expr", BLENDER_SETUP, "-o", f"{dest}/frame-#####", "-F", "PNG", "-s", str(start), "-e", str(end), "-a", "--", json.dumps(opts)]
    code, out, s = run(cmd, cwd=work)
    # a video's frames: this run's H.264 part, encoded here on this GPU's CPUs while the others render theirs
    if not code and opts.get("video"):
        import farm_plan

        seg = f"{dest}/run-{start:05d}.mp4"
        pngs = [f"{dest}/frame-{f:05d}.png" for f in range(start, end + 1)]
        c, o, _ = farm_plan.encode(dest, seg, opts["fps"], None, run, start=start, frames=end - start + 1)
        code, out = (c, out + o) if c else (0, out)
        for p in pngs:
            if os.path.exists(p):
                os.remove(p)
    vol.commit()
    times = [int(m) * 60 + float(x) for m, x in re.findall(r"Time: (\d+):([\d.]+)", out)]
    return {"code": code, "out": out[-2000:], "s": s, "frames": end - start + 1, "render_s": times, "kind": kind(), **life()}


# 8 cores: the coordinator reads every frame's keys while it mixes the sound, then joins the runs and measures the
# true peak. On 2 (12-06, round 42) the keys took 7-22 s a cut and the job 1 minute to start drawing
# the coordinator's reserved CPU (a floor it can burst over): its keys read on it, CPU-bound (12-07 crowd test: 5-7 s alone,
# 20-31 s among other pieces' jobs, on twice the CPU-seconds)
COORD_CPU = float(os.environ.get("RAEA_FARM_COORD_CPU", "8"))


# spare coordinators kept warm while any job runs, and each kept up a while after its job: a job's coordinator otherwise
# starts cold behind the hundreds of part containers a round's cuts ask for (12-07, round 57: of 15 jobs, 7 heard
# their coordinator's first line 15-222 s after the farm took them, the others in under 1 s)
COORD_BUFFER = int(os.environ.get("RAEA_FARM_COORD_BUFFER", "4"))


@app.function(cpu=COORD_CPU, memory=8192, volumes={ROOT: vol}, timeout=24 * 3600, secrets=[secret], buffer_containers=COORD_BUFFER, scaledown_window=CPU_SCALEDOWN)
def coordinate(id: str, args: list[str], opts: dict):
    import farm_media
    import farm_plan

    log = Log(id)
    log(f"raea farm: raea {' '.join(args)}")
    t_start = [time.time()]
    # CPU beside each step's wall time: a step whose wall grows with the farm's crowd while its CPU stays flat waits
    # on the volume, not on this container (12-07, round 52: media 5 s alone, 17-19 s with a box's cuts at once)
    import resource

    def cpu_now():
        a, b = resource.getrusage(resource.RUSAGE_SELF), resource.getrusage(resource.RUSAGE_CHILDREN)
        return a.ru_utime + a.ru_stime + b.ru_utime + b.ru_stime

    c_start = [cpu_now()]
    vol.reload()
    t_start.append(time.time())
    work = f"{JOBS}/{id}/work"
    try:
        farm_media.fetch(work, f"{ROOT}/blobs", log)
        farm_media.unlink_written(work, args, log)
    except Exception as e:  # a file that didn't come, or came back as another: the job doesn't run
        log(f"raea farm: {e}", err=True)
        open(f"{JOBS}/{id}/changed.txt", "w").close()  # nothing made: /out answers with an empty tar
        vol.commit()
        log.end(1)
        return
    # the media just linked (or fetched) into the job, committed before any GPU container reloads to render it: without
    # this a still on this container found the footage and every GPU run of a video didn't ("No such file", 11-25)
    t_start.append(time.time())
    c_start.append(cpu_now())
    vol.commit()
    t_start.append(time.time())
    before = snapshot(work, unread(args))
    t_start.append(time.time())
    # where a job's start goes, said when it's slow, as its end is
    if t_start[-1] - t_start[0] > 5:
        d = [b - a for a, b in zip(t_start, t_start[1:])]
        log(f"raea farm: the job's start took {sum(d):.0f} s: reloading {d[0]:.1f} s, its media {d[1]:.1f} s (CPU {c_start[1] - c_start[0]:.1f} s), saving {d[2]:.1f} s, listing its files {d[3]:.1f} s")
    # a container to pack its files warmed now, in the background: the box asks for them as the job ends, and a pack_out
    # started cold then held a cut's files 23 s (12-08, round 81: packed 1.5 s after the end on a warm one). It stays up
    # CPU_SCALEDOWN after, longer than a job takes, at about half a cent of idle container a job
    threading.Thread(target=warm_pack, daemon=True).start()
    try:
        # a video's frames' keys (farm_keys.py): its runs kept by them under the raea that drew them (a release's
        # version and the build's own file, so a new engine starts a store of its own; kept=0 draws every frame), and
        # its clips read from copies at the size they're drawn (farm_proxy.py, made on containers with no GPU)
        exe = os.path.realpath(raea_path())
        st = os.stat(exe)
        opts = {**opts, "share_bundle": lambda: share_bundle(id), "here": lambda: copy_here(id), "keys": f"{ROOT}/kept", "raea": f"{exe}:{st.st_size}:{int(st.st_mtime)}", "proxies": f"{ROOT}/proxies", "proxy_commit": vol.commit, "commit": vol.commit,
                "proxy_make": lambda todo: raea_proxy.starmap(todo, order_outputs=False, return_exceptions=True)}
        code = farm_plan.dispatch(args, {**opts, "id": id}, work, log, raea_run, blender_run, CPU_ENV, run, vol.reload, raea_cpu_run if opts.get("cpus") else None)
    except Exception as e:  # the job's own failure, said in its log; the farm goes on
        log(f"raea farm: {e!r}", err=True)
        code = 1
    if code == 0:
        floor_here(args, work, log)
    forget_folder(id)
    t_end = [time.time()]
    vol.commit()
    t_end.append(time.time())
    # what the job's GPU containers committed (a whole render's stills, its folder output) is only seen here after a
    # reload: without it a render to a folder came back empty while a joined .mp4, written here, came back (11-20).
    # Another job's open files in this coordinator refuse a reload (ConflictError, 11-21: a 500 for the box): try again,
    # and if it still won't, go on with what this container sees rather than lose a finished render
    for pause in (0.5, 1, 2, 4, 0):
        try:
            vol.reload()
            break
        except Exception as e:  # modal.exception.ConflictError
            if not pause:
                log(f"raea farm: the volume wouldn't reload ({e}); returning what this container sees", err=True)
            else:
                time.sleep(pause)
    t_end.append(time.time())
    after = snapshot(work, unread(args))
    t_end.append(time.time())
    changed = [p for p, v in after.items() if before.get(p) != v]
    if opts.get("media"):
        # the job's media stays here until the box names where in R2 it goes (POST media); the rest comes back in /out
        media = farm_media.outputs(work, changed)
        with open(f"{JOBS}/{id}/media.json", "w") as f:
            json.dump(media, f)
        kept = {m["path"] for m in media}
        changed = [p for p in changed if p not in kept]
    with open(f"{JOBS}/{id}/changed.txt", "w") as f:
        f.write("".join(p + "\n" for p in changed))
    shutil.rmtree(f"{JOBS}/{id}/frames", ignore_errors=True)
    t_end.append(time.time())
    vol.commit()
    t_end.append(time.time())
    # where a job's end goes, said when it's slow (12-01: 17-60 s between the join and the box hearing it's done)
    if t_end[-1] - t_end[0] > 5:
        d = [b - a for a, b in zip(t_end, t_end[1:])]
        log(f"raea farm: the job's end took {sum(d):.0f} s: saving {d[0]:.1f} s, reloading {d[1]:.1f} s, listing what changed {d[2]:.1f} s, clearing its frames {d[3]:.1f} s, saving again {d[4]:.1f} s")
    log.end(code)



def floor_here(args, work, log):
    """A cut's floor (`raea floor CUT --manifest M`: its clipped text, contrast, freezes, flashing, loudness, blotching)
    measured on the farm beside the job's end rather than in it: the cut and its manifest copied aside on the volume,
    floor_run spawned on them, and its call named beside the cut (CUT-stem.floor-call), which comes back to the box with
    the job's files. The box's check fetches the findings (GET /v1/floor/CALL, sdk/goal packs/floor.ts floorAhead) while
    it hears and sees the cut, and measures them itself when that fails. 12-08: measured on the box it was most of a
    cut's check (94-132 s with six at once, round 77); measured in the job (#456) it held each job 84-90 s on a
    coordinator before the box had its cut (round 78's Body Shop), as long as it saved"""
    a = args[1:] if args and args[0] == "raea" else args
    if not a or a[0] != "render" or "-o" not in a or "--manifest" not in a:
        return
    out, man = (os.path.join(work, a[a.index(f) + 1]) for f in ("-o", "--manifest"))
    if not out.endswith(".mp4") or not os.path.isfile(out) or not os.path.isfile(man):
        return
    t0 = time.time()
    try:
        aside = f"{ROOT}/floor/{uuid.uuid4().hex}"
        os.makedirs(aside)
        shutil.copyfile(out, f"{aside}/cut.mp4")
        shutil.copyfile(man, f"{aside}/cut.render.json")
        # saved now, not with the job's end (5-21 s later with four cuts at once, round 80), so floor_run finds it at once
        vol.commit()
        call = floor_run.spawn(aside)
        with open(os.path.splitext(out)[0] + ".floor-call", "w") as f:
            f.write(call.object_id)
        log(f"raea farm: its floor is measured beside the job's end ({call.object_id}), for the box's check; started in {time.time() - t0:.1f} s")
    except Exception as e:  # the box measures it
        log(f"raea farm: its floor wasn't started here (the box measures it): {e!r}")


# the copy aside is committed by its coordinator as the job ends, after this was spawned: seen within FLOOR_SEEN_S
FLOOR_SEEN_S = 120


@app.function(cpu=8, memory=8192, volumes={ROOT: vol}, timeout=600, max_containers=CPUS, scaledown_window=CPU_SCALEDOWN)
def floor_run(aside: str) -> dict:
    """floor_here's measure: the release raea's floor on the cut copied aside, as {raea, findings} (the shape the box's
    check keeps), or {refused} when raea floor said why it couldn't. The copy is gone after"""
    try:
        seen = False
        for _ in range(FLOOR_SEEN_S):
            vol.reload()
            if os.path.isfile(f"{aside}/cut.mp4") and os.path.isfile(f"{aside}/cut.render.json"):
                seen = True
                break
            time.sleep(1)
        if not seen:
            return {"refused": "the cut never reached the farm's volume"}
        tmp = f"/tmp/floor-{uuid.uuid4().hex[:8]}"
        os.makedirs(tmp)
        shutil.copyfile(f"{aside}/cut.mp4", f"{tmp}/cut.mp4")
        shutil.copyfile(f"{aside}/cut.render.json", f"{tmp}/cut.render.json")
        # the farm's own raea (a build of main when it has one: its floor reads every text's contrast in one pass, #461,
        # where the release's seeks once per text, 41 of a cut's 57 s), its report named as the release the box runs
        r = subprocess.run([raea_path(), "floor", "cut.mp4", "--manifest", "cut.render.json", "-o", "floor.json"], cwd=tmp, capture_output=True, text=True, timeout=500,
                           env={**os.environ, "HOME": "/tmp/home", "RAEA_RECORD": "off", "RAEA_FLOOR_MEASURING": "1"})
        if not os.path.isfile(f"{tmp}/floor.json"):
            return {"refused": (r.stderr or r.stdout).strip()[-300:] or f"raea floor exited {r.returncode}"}
        with open(f"{tmp}/floor.json") as f:
            return {"raea": RAEA, "findings": json.load(f).get("findings", [])}
    finally:
        shutil.rmtree(aside, ignore_errors=True)
        try:
            vol.commit()
        except Exception:
            pass

def seams(g):
    """a split screen's seams: rows (h) or columns (v) where the picture jumps across nearly all of the frame, as a
    cut between two pictures does and nothing filmed does (a caption's box spans part of it, a horizon is soft)"""
    import numpy as np

    found = []
    for axis, d in (("h", np.abs(np.diff(g, axis=0))), ("v", np.abs(np.diff(g, axis=1)).T)):
        n = d.shape[0]
        share = (d > 24).mean(axis=1)
        for i in range(int(n * 0.08), int(n * 0.92)):
            if share[i] > 0.7 and share[i] >= share[max(i - 1, 0)] and share[i] >= share[min(i + 1, n - 1)]:
                found.append([axis, i + 1, round(float(share[i]), 2)])
    return found


def read_scenes(frames):
    """Each base64 JPEG's scene (farm_scene.Scene.read and its seams), None for one that isn't a picture"""
    import base64
    import cv2
    import numpy as np
    import farm_scene

    global SCENE
    with SCENE_LOCK:
        if SCENE is None:
            SCENE = farm_scene.Scene()
        out = []
        for b64 in frames:
            im = cv2.imdecode(np.frombuffer(base64.b64decode(b64), np.uint8), cv2.IMREAD_COLOR)
            if im is None:
                out.append(None)
                continue
            r = SCENE.read(im)
            r["seams"] = seams(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.int16))
            out.append(r)
    return out


# A cut's frames went through the API's one core one after another, inside its event loop: 70 frames of a 35 s ad took
# 37-47 s, and for that long every other call waited (a render's start 48 s, /v1/health 41 s, each job's follow; 12-01).
# More than SCENE_HERE frames are shared out to these, SCENE_PART each; fewer are read in the API on a thread.
# A frame takes about 1.3 s (five models), so a part of 6 is about 9 s even warm: a 28 s cut's 57 frames took 8.9 s warm
# and 12.3 s cold, and each cut's check waited on it (12-07, round 58: Dutch's four publishes 85-93 s each). Parts of 2.
SCENE_HERE = 2
SCENE_PART = 2


# A finished job's files packed (GET out) and the job removed (DELETE), each in a container of its own, one request at a
# time: its reload has nothing open to wait for. In the API they waited behind its gate, which holds a reload until no
# upload is in the volume: with six runs sending folders a finished cut waited up to 100 s, a 503, and again (12-07,
# round 54: Dutch's cuts ended at 88-173 s and their files reached the box at 122-217 s)
@app.function(image=SMALL, cpu=2, memory=4096, volumes={ROOT: vol}, timeout=300, max_containers=CPUS, scaledown_window=CPU_SCALEDOWN)
def pack_out(id: str, pack: list[str], asked: float = 0.0):
    """the job's packed files in 8 MB pieces, as the API sends them on: whole, one 100 MB cut took 4 s more to come back
    from here than to pack (12-08). Packed to a file first, so a tar that fails says so before the first piece. With no
    id it packs nothing: a coordinator's call to have a container up when its job ends (warm_pack)"""
    if id is None:
        return
    t0 = time.time()
    # how long the call waited for this container (12-08, round 88: a cut's files took 150 s to start coming, and the
    # pack itself wasn't the slow part)
    if asked and t0 - asked > 10:
        print(f"pack_out {id}: waited {t0 - asked:.0f} s for a container", flush=True)
    vol.reload()
    t1 = time.time()
    out = f"/tmp/{uuid.uuid4().hex}.tar"
    try:
        with open(out, "wb") as f:
            r = subprocess.run(["tar", *pack, "-cf", "-", "-C", f"{JOBS}/{id}/work", "--verbatim-files-from", "-T", f"{JOBS}/{id}/changed.txt"], stdout=f, stderr=subprocess.PIPE)
        if r.returncode:
            raise RuntimeError(f"the results didn't pack: {r.stderr.decode().strip()}")
        # where a slow one's time went (12-08, round 87: two cuts' files took 144 and 152 s to answer, most 1-30 s)
        if time.time() - t0 > 20:
            print(f"pack_out {id}: reload {t1 - t0:.1f} s, tar {time.time() - t1:.1f} s, {os.path.getsize(out) / 1e6:.0f} MB", flush=True)
        with open(out, "rb") as f:
            while piece := f.read(8 << 20):
                yield piece
    finally:
        if os.path.exists(out):
            os.remove(out)


def warm_pack():
    """pack_out called with nothing to pack, so a container of it is up for the job's files (coordinate)"""
    try:
        for _ in pack_out.remote_gen(None, []):
            pass
    except Exception:
        pass


@app.function(image=SMALL, cpu=1, memory=1024, volumes={ROOT: vol}, timeout=300, max_containers=CPUS, scaledown_window=CPU_SCALEDOWN)
def drop_job(id: str):
    vol.reload()
    shutil.rmtree(f"{JOBS}/{id}", ignore_errors=True)
    vol.commit()


# kept up as the CPU runs are (CPU_SCALEDOWN): a round checks its cuts minutes apart, and each check met cold ones
@app.function(cpu=2, memory=4096, timeout=600, max_containers=CPUS, scaledown_window=CPU_SCALEDOWN)
def scene_run(frames: list[str]) -> list:
    return read_scenes(frames)


@app.function(cpu=1, memory=4096, volumes={ROOT: vol}, secrets=[secret, groq_secret], timeout=3600)
@modal.concurrent(max_inputs=32)
@modal.asgi_app()
def api():
    import asyncio

    import farm_gate

    from fastapi import FastAPI, HTTPException, Request
    from fastapi.responses import JSONResponse, PlainTextResponse, Response, StreamingResponse

    web = FastAPI()
    token = os.environ["RAEA_CLOUD_TOKEN"]

    # requests that touch the volume share it, and a reload waits until none of them is in it (farm_gate.py)
    gate = farm_gate.Gate(vol)
    # under Modal's 150 s web request limit, past which the request is lost (408) and a box can't ask again
    RELOAD_WAIT_S = 100

    async def reloaded():
        """the coordinator's commits seen here, or a 503 the box tries again on (the job is still all here)"""
        if not await gate.reload(within=RELOAD_WAIT_S):
            raise HTTPException(503, "the farm's volume is busy: try again")

    def check(req: Request):
        got = req.headers.get("authorization", "").removeprefix("Bearer ") or req.query_params.get("token", "")
        if got != token:
            raise HTTPException(401, "a raea cloud token is needed (Authorization: Bearer)")

    @web.get("/healthz")
    def healthz():
        return PlainTextResponse("ok")

    @web.get("/v1/health")
    def health(req: Request):
        check(req)
        return {"raea": RAEA, "blender": BLENDER, "device": {"renders": "gpu", "name": f"raea on {'/'.join(RAEA_GPUS)}, Blender on {'/'.join(BLENDER_GPUS)}, up to {GPUS} at once"}, "farm": True, "jobs": []}

    # what's said in a piece of sound, word by word, for a box's `raea words` (server/words.ts): a box has no
    # transcriber of its own (raea's is parakeet-mlx, Mac only), so Whisper large-v3 on Groq hears it here, and only
    # Groq. The body is one MP3 piece (16 kHz mono,
    # at most 10 minutes; the box cuts the pieces), the answer its words in the piece's own seconds. 11-25, Shane: "give
    # it whatever we use for indexing and libraries and sync", so agents check the words their cuts say.

    @web.get("/v1/floor/{call}")
    async def floor(call: str, req: Request):
        """a cut's floor measured beside its job's end (floor_here): {raea, findings}, or {refused}; 202 while it's still
        measured (ask again), 404 for a call that isn't one"""
        check(req)
        try:
            fc = modal.FunctionCall.from_id(call)
            return await fc.get.aio(timeout=60)
        except (TimeoutError, getattr(modal.exception, "TimeoutError", TimeoutError)):
            return JSONResponse({"measuring": True}, status_code=202)
        except Exception as e:  # modal.exception.OutputExpiredError, NotFoundError, the function's own failure
            raise HTTPException(404, f"no floor for {call}: {e!r}"[:300])

    @web.post("/v1/scene")
    async def scene(req: Request):
        """what's in a video's frames, for raea goal check's frames and place packs and `raea make place` (farm_scene.py): the body is
        {"frames": [base64 JPEG, ...]} (at most 400), the answer each frame's size, its faces and split-screen seams
        (each face [x, y, w, h, "face", score]), a grid of where people are, and its things
        (COCO's, and words in the shot as "text") as [x, y, w, h, label, score], and each line of text read as texts
        [x, y, w, h, "the text", score], in that frame's pixels"""
        check(req)
        body = await req.json()
        frames = body.get("frames") if isinstance(body, dict) else None
        if not isinstance(frames, list) or not frames:
            raise HTTPException(400, 'the body is {"frames": [base64 JPEG, ...]}')
        if len(frames) > 400:
            raise HTTPException(413, "at most 400 frames a call")
        if len(frames) <= SCENE_HERE:
            out = await asyncio.to_thread(read_scenes, frames)
        else:
            parts = [frames[i:i + SCENE_PART] for i in range(0, len(frames), SCENE_PART)]
            out = [r async for part in scene_run.map.aio(parts) for r in part]
        return {"model": "pphumanseg-2023mar+yolox-s-2022nov+ppocrv3-db-2023may+yunet-2023mar+rapidocr-ppocrv4", "frames": out}

    @web.post("/v1/words")
    async def words(req: Request):
        import base64
        import json as _json
        import urllib.error
        import urllib.request

        check(req)
        groq = os.environ.get("GROQ_API_KEY", "")
        if not groq:
            raise HTTPException(503, "the farm has no Groq key for words (Modal secret raea-farm-groq)")
        mp3 = await req.body()
        if not mp3:
            raise HTTPException(400, "the body is the sound: an MP3, 16 kHz mono, at most 10 minutes")
        if len(mp3) > 24 << 20:
            raise HTTPException(413, "a piece is at most 24 MB: send 10-minute pieces at 32 kb/s")

        def ask_groq():
            fields = [("model", GROQ_WHISPER), ("response_format", "verbose_json"), ("timestamp_granularities[]", "word"), ("timestamp_granularities[]", "segment")]
            if req.query_params.get("language"):
                fields.append(("language", req.query_params["language"]))
            b = "raea" + os.urandom(12).hex()
            data = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields)
            data += f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="piece.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode() + mp3 + f"\r\n--{b}--\r\n".encode()
            r = urllib.request.Request("https://api.groq.com/openai/v1/audio/transcriptions", data=data, headers={"authorization": f"Bearer {groq}", "content-type": f"multipart/form-data; boundary={b}", "user-agent": "raea-farm"})
            try:
                with urllib.request.urlopen(r, timeout=120) as f:
                    return 200, _json.load(f), 0
            except urllib.error.HTTPError as e:
                return e.code, {"error": e.read()[:500].decode("utf8", "replace")}, float(e.headers.get("retry-after") or 0)

        def ask():
            # a round's takes all at once meet Groq's rate limit: wait as long as it says, a few times, then fail
            for n in range(4):
                code, got, wait = ask_groq()
                if code not in (429, 500, 502, 503) or n == 3:
                    return code, got
                print(f"words: Groq said {code}, asking again in {min(max(wait, 2 ** n), 20):.0f} s", flush=True)
                time.sleep(min(max(wait, 2 ** n), 20))

        code, got = await asyncio.to_thread(ask)
        if code != 200:
            raise HTTPException(502, f"Groq Whisper said {code}: {got.get('error', '')}")
        ws = [{"text": w.get("word", "").strip(), "start": float(w.get("start", 0)), "end": float(w.get("end", w.get("start", 0)))} for w in got.get("words") or [] if w.get("word", "").strip()]
        # each word widened onto its sound (farm_words.py): Whisper's edges sit inside it, and cuts are put on them
        import farm_words

        try:
            ws = await asyncio.to_thread(farm_words.widen, mp3, ws)
        except RuntimeError as e:
            raise HTTPException(400, f"the words' edges need the sound decoded: {e}")
        return {"model": f"groq/{GROQ_WHISPER}", "duration": got.get("duration"), "text": got.get("text", ""), "words": ws}

    # a finished job nobody removed (a box too old to send DELETE, or one that stopped first) goes after this, as
    # server/jobs.ts's KEEP_MS
    KEEP_S = 3600

    def sweep():
        """the finished jobs this container sees left longer than KEEP_S, moved to TRASH (empty_trash removes them,
        outside the gate): their ids"""
        gone, now = [], time.time()
        for id in os.listdir(JOBS) if os.path.isdir(JOBS) else []:
            try:
                ended = os.path.getmtime(f"{JOBS}/{id}/changed.txt")  # written as the job ends
            except OSError:  # still running
                continue
            if now - ended > KEEP_S:
                os.makedirs(TRASH, exist_ok=True)
                try:
                    os.rename(f"{JOBS}/{id}", f"{TRASH}/{id}-{uuid.uuid4().hex[:8]}")
                except OSError:
                    continue  # left for the next sweep
                gone.append(id)
        return gone

    def empty_trash():
        """TRASH emptied: the volume's next commit takes the removal with it"""
        for n in os.listdir(TRASH) if os.path.isdir(TRASH) else []:
            shutil.rmtree(f"{TRASH}/{n}", ignore_errors=True)

    async def forget(ids):
        for id in ids:
            for k in (id, f"{id}:exit"):
                await logs.pop.aio(k, None)

    @web.post("/v1/jobs")
    async def start(req: Request):
        check(req)
        args = json.loads(req.query_params.get("args", "null"))
        if not isinstance(args, list) or not all(isinstance(a, str) for a in args):
            raise HTTPException(400, "args must be a JSON array of strings: raea's own arguments")
        q = req.query_params
        opts = {"gpus": min(int(q.get("gpus", JOB_GPUS)), GPUS), "cpus": min(int(q.get("cpus", JOB_CPUS)), CPUS), "kept": q.get("kept", "1") != "0", "gpu": q.get("gpu"), "nv": q.get("nv") if q.get("nv") in ("0", "1") else None, "max_usd": float(q["max_usd"]) if "max_usd" in q else None, "media": q.get("media") == "1"}
        id = str(uuid.uuid4())
        work = f"{JOBS}/{id}/work"
        async with gate.use():
            os.makedirs(work)
            tar = f"{JOBS}/{id}/in.tar"
            with open(tar, "wb") as f:
                async for chunk in req.stream():
                    f.write(chunk)
            # GNU tar reads the compression itself, refuses members with .. and strips a leading /
            x = await asyncio.to_thread(subprocess.run, ["tar", "-xf", tar, "-C", work, "--no-same-owner", "--no-same-permissions"], capture_output=True, text=True)
            os.remove(tar)
            if x.returncode:
                shutil.rmtree(f"{JOBS}/{id}", ignore_errors=True)
                raise HTTPException(400, f"the folder didn't unpack: {x.stderr.strip()}")
            swept = await asyncio.to_thread(sweep)
            await vol.commit.aio()
        await forget(swept)
        if swept:
            asyncio.get_running_loop().run_in_executor(None, empty_trash)  # not awaited: the job starts now
        await logs.put.aio(id, [])
        await coordinate.spawn.aio(id, args, opts)
        return {"id": id}

    # a project's footage by hash, sent once (11-25: StreetTalk's 1.9 GB of interviews went in every render's tar, even
    # one frame's, and three at once ran the box out of memory): the box asks which the farm has, PUTs the rest, and a
    # job's .raea-cloud-media.json names them with no href (farm_media.fetch uses them from the cache)
    @web.post("/v1/blobs/have")
    async def blobs_have(req: Request):
        check(req)
        objects = (await req.json()).get("objects") or []
        await gate.reload(wait=False)  # the volume in use: what this container sees will do (a blob it lacks is sent again)
        have = []
        async with gate.use():
            for o in objects[:5000]:
                oid, size = str(o.get("oid", "")), int(o.get("size", -1))
                blob = f"{ROOT}/blobs/{oid}"
                if len(oid) == 64 and all(c in "0123456789abcdef" for c in oid) and os.path.exists(blob) and os.path.getsize(blob) == size:
                    have.append(oid)
        return {"have": have, "links": 1}

    @web.put("/v1/blobs/{oid}")
    async def blob_put(oid: str, req: Request):
        import hashlib

        check(req)
        if len(oid) != 64 or any(c not in "0123456789abcdef" for c in oid):
            raise HTTPException(400, "not an object id: 64 hex characters")
        size = int(req.query_params.get("size", "-1"))
        async with gate.use():
            os.makedirs(f"{ROOT}/blobs", exist_ok=True)
            blob = f"{ROOT}/blobs/{oid}"
            if os.path.exists(blob) and os.path.getsize(blob) == size:
                return {"oid": oid, "bytes": size, "had": True}
            tmp = f"{blob}.up-{uuid.uuid4().hex[:8]}"
            h = hashlib.sha256()
            n = 0
            try:
                with open(tmp, "wb") as f:
                    async for chunk in req.stream():
                        h.update(chunk)
                        f.write(chunk)
                        n += len(chunk)
                if h.hexdigest() != oid or n != size:
                    raise HTTPException(400, f"the file came as {h.hexdigest()[:12]}… ({n} bytes), not {oid[:12]}… ({size} bytes)")
                os.replace(tmp, blob)
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)
            await vol.commit.aio()
        return {"oid": oid, "bytes": n}

    @web.get("/v1/jobs/{id}")
    async def follow(id: str, req: Request):
        check(req)
        start = int(req.query_params.get("from", 0))
        until = time.time() + 20
        while True:
            lines = await logs.get.aio(id)
            if lines is None:
                raise HTTPException(404, "no such job")
            code = await logs.get.aio(f"{id}:exit")
            if len(lines) > start or code is not None or time.time() > until:
                body = {"log": lines[start:], "next": len(lines)}
                return JSONResponse(body if code is None else {**body, "exit": code})
            await asyncio.sleep(0.5)

    @web.get("/v1/jobs/{id}/media")
    async def media_list(id: str, req: Request):
        check(req)
        if await logs.get.aio(f"{id}:exit") is None:
            raise HTTPException(404, "no such finished job")
        await reloaded()
        async with gate.use():
            p = f"{JOBS}/{id}/media.json"
            return {"objects": json.load(open(p)) if os.path.exists(p) else []}

    @web.post("/v1/jobs/{id}/media")
    async def media_send(id: str, req: Request):
        import farm_media

        check(req)
        if await logs.get.aio(f"{id}:exit") is None:
            raise HTTPException(404, "no such finished job")
        await reloaded()
        body = await req.json()
        objects = body.get("objects") if isinstance(body, dict) else None
        if not isinstance(objects, list):
            raise HTTPException(400, "objects: [{path, oid, href, header}]")
        # said in this container's log, not the job's (its log is done, and Log would start it again)
        try:
            async with gate.use():
                return await asyncio.to_thread(farm_media.upload, f"{JOBS}/{id}/work", objects, print)
        except ValueError as e:
            raise HTTPException(400, str(e))

    @web.get("/v1/jobs/{id}/out")
    async def out(id: str, req: Request):
        check(req)
        t0 = time.time()
        if await logs.get.aio(f"{id}:exit") is None:
            raise HTTPException(404, "no such finished job")
        t1 = time.time()
        pack = {"zst": ["--zstd"], "gz": ["--gzip"], "tar": []}.get(req.query_params.get("as", "zst"), ["--zstd"])
        # sent on as its pieces come, the first awaited here so a tar that failed is a 500, not a cut-off answer
        pieces = pack_out.remote_gen.aio(id, pack, time.time())
        try:
            first = await pieces.__anext__()
        except StopAsyncIteration:
            first = b""
        except RuntimeError as e:
            raise HTTPException(500, str(e))
        # where a slow first piece's time went (12-08, round 88: 150 s before a cut's files began)
        if time.time() - t0 > 20:
            print(f"out {id}: its exit read in {t1 - t0:.1f} s, its first piece {time.time() - t1:.1f} s after", flush=True)

        async def body():
            yield first
            async for piece in pieces:
                yield piece

        return StreamingResponse(body(), media_type="application/octet-stream")

    # GET out reads and never removes: when it removed the job before its answer was sent, an answer lost on the way
    # lost the render. The box removes it here once the files have arrived whole
    @web.delete("/v1/jobs/{id}")
    async def drop(id: str, req: Request):
        check(req)
        if await logs.get.aio(f"{id}:exit") is None:
            raise HTTPException(404, "no such finished job")
        # removed in a container of its own, the answer not held for it (the box waits on this answer before it goes on)
        await drop_job.spawn.aio(id)
        await forget([id])
        return {"id": id, "dropped": True}

    return web
