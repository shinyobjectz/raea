# A raea cloud box as a Fly Machine (12-03: the boxes moved off Sprites, which ran at most 10 at once, read their disk
# in about 26 ms a read, and stopped at 8 cores and 16 GB). What a Sprite's setup script installed is built in
# here once: Ubuntu as the Sprites ran it, raea's Linux release, Node, Chrome for the Google sign-in, ffmpeg, the PDF
# tools and brand faces, the ACP agents and sdk/cloud's server. The home folder (/home/raea: the agents' sign-ins,
# ~/.raea-cloud.env, ~/work) is the Machine's volume, so a new image changes the programs and keeps everything else.
# deploy/fly/box.sh builds it from sdk/cloud:
#
#   fly deploy --build-only --push -c deploy/fly/image.toml --build-arg RAEA_VERSION=0.1.17-rc3 ...
FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive

# what setup.sh installed: raea's runtime libraries and Mesa's lavapipe (the box draws previews on its CPU; its renders
# go to the farm), ffmpeg and the PDF tools (12-02: every agent installed them itself at each project's start), Python
# (the footage prep's transcript file), the sign-in browser's display, and sudo for an agent that needs a package
# zip: a playable for every network ships as a ZIP too (12-07, round 59: "zip: command not found"; #431 put it in
# image/Dockerfile, the self-hosted image, by mistake). file, jq and xxd: what a file is, a JSON file read, its first bytes
# (12-08, round 95: client E's "file media/brand/*logo*" ended its call with exit 127)
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      ca-certificates curl git git-lfs zstd xz-utils bzip2 zip unzip procps less ripgrep openssl sudo python3 file jq xxd \
      libasound2t64 libfontconfig1 libvulkan1 mesa-vulkan-drivers vulkan-tools ffmpeg poppler-utils \
      xvfb x11vnc xdotool fonts-noto-color-emoji python3-opencv python3-pil > /dev/null \
    && for f in fonts-inter fonts-roboto fonts-open-sans fonts-lato fonts-montserrat fonts-noto-core fonts-ibm-plex \
         fonts-bebas-neue fonts-urw-base35 fonts-liberation2; do apt-get install -y -qq --no-install-recommends "$f" > /dev/null 2>&1 || echo "no $f"; done \
    && curl -fsSLo /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
    && apt-get install -y -qq /tmp/chrome.deb > /dev/null && rm -f /tmp/chrome.deb \
    && rm -rf /var/lib/apt/lists/*

ARG NODE=24.22.0
RUN curl -fsSL "https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.xz" | tar -xJ -C /opt \
    && ln -sf /opt/node-v$NODE-linux-x64/bin/node /opt/node-v$NODE-linux-x64/bin/npm /opt/node-v$NODE-linux-x64/bin/npx /usr/local/bin/

# the box's user, uid 1000 as the image's entrypoint expects; /home/sprite is the same folder, so the paths a project
# moved from a Sprite wrote down (its agents' transcripts, its settings) still open
RUN (userdel -r ubuntu 2> /dev/null || true) && useradd -m -u 1000 -s /bin/bash raea \
    && echo 'raea ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/raea && chmod 440 /etc/sudoers.d/raea \
    && ln -s /home/raea /home/sprite

# raea, checked against its release's .sha256
ARG RAEA_VERSION
ARG RAEA_REPO=shinyobjectz/raea
RUN set -e; : "${RAEA_VERSION:?--build-arg RAEA_VERSION}"; f=raea-$RAEA_VERSION-linux-x86_64.tar.gz; \
    u=https://github.com/$RAEA_REPO/releases/download/v$RAEA_VERSION; \
    cd /tmp && curl -fsSL -o $f "$u/$f" && curl -fsSL -o $f.sha256 "$u/$f.sha256" && sha256sum -c --quiet $f.sha256 \
    && mkdir -p /opt/raea && tar -xzf $f -C /opt/raea --strip-components=1 && rm -f $f $f.sha256 \
    && /opt/raea/bin/raea --version

WORKDIR /opt/raea-cloud
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit --loglevel=error
# the agents, by ACP registry id, with the server they're started by (agents.ts reads its neighbours)
COPY server server
ARG AGENTS="antigravity-acp claude-acp kimi-code"
RUN node server/agents.ts install $AGENTS
COPY src src
COPY image image
# OpenCV's YuNet face detector (232 KB, MIT), for image/faces.py: prep writes where each take's faces are
# (footage/faces.json), a fact the agent frames by (12-05: agents guessed each 9:16 crop and cut the speaker off)
RUN curl -fsSL -o /opt/yunet.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx \
    && python3 -c "import cv2; cv2.FaceDetectorYN.create('/opt/yunet.onnx', '', (640, 360))" && chmod +x image/faces.py
# raea's SDK files fixed after the release the image installs (image/sdk-overlay, by their path under share/raea/sdk),
# each only while the installed file still has the fault, so a release with the fix keeps its own. 12-03: 0.1.17-rc4's
# goal.ts named-imports spawn, which raea's runtime hasn't got, and every raea goal check on a box died (raea #329)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/goal.ts; \
    if grep -q 'import { spawn } from "node:child_process"' "$f"; then cp image/sdk-overlay/goal/src/packs/goal.ts "$f" && echo "overlay: goal.ts"; fi
# 12-06: 0.1.17-rc5's CTA check read "example.com" and "$60" heard as one word each against the brief's two, so a CTA said
# whole was an ERROR (raea #367)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/cut.ts; \
    if grep -q 'const spoken = words.map((w) => norm(w.text)).filter(Boolean)' "$f"; then cp image/sdk-overlay/goal/src/packs/cut.ts "$f" && echo "overlay: cut.ts"; fi
# 12-06: 0.1.17's check asked the farm for a cut's words (66 s, a cold transcriber), then for its scene, one after the
# other; they're asked together now
RUN f=/opt/raea/share/raea/sdk/goal/src/run.ts; \
    if ! grep -q 'keptGaps(abs, takeGaps)' "$f"; then cp image/sdk-overlay/goal/src/run.ts "$f" && echo "overlay: run.ts"; fi
# 12-08: raea check TAKE IN-OUT says the span to use in place of one that cuts a word (snap.ts, which run.ts imports)
# 12-08, round 89: and keeps a take's clean places on disk (keptGaps), so a check a clip at a time doesn't find them again
RUN f=/opt/raea/share/raea/sdk/goal/src/snap.ts; \
    if ! grep -q 'export async function keptGaps' "$f" 2>/dev/null; then cp image/sdk-overlay/goal/src/snap.ts "$f" && echo "overlay: snap.ts"; fi
# 12-06: 0.1.17's sound check took the middle of two overlapping voices' words as a boundary between words, inside both,
# and told round 42's client B agent to cut there ("Come" stayed cut in two)
# 12-08: a cut word's finding ends in the span to use for its clip (clean.ts; round 88's client D: four prechecks found the
# same 20 cut words its own snapping never fixed)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/clean.ts; [ -f "$f" ] || { cp image/sdk-overlay/goal/src/packs/clean.ts "$f" && echo "overlay: clean.ts"; }
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/sound.ts; \
    if ! grep -q 'withUse' "$f"; then cp image/sdk-overlay/goal/src/packs/sound.ts "$f" && echo "overlay: sound.ts"; fi
# 12-07: 0.1.17's check read a stretch of black picture (lavapipe drew no page) only as "nothing changes"; the floor pack
# now says where the picture is black while the edit shows its clips and text
# media.ts with floor.ts, whose black stretches come from the scene reader's decode (media.ts decode, 12-08)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/floor.ts; \
    if ! grep -q 'export const FETCH_SH' "$f"; then cp image/sdk-overlay/goal/src/packs/floor.ts "$f" && echo "overlay: floor.ts"; fi
RUN f=/opt/raea/share/raea/sdk/goal/src/media.ts; \
    if ! grep -q 'export function decode' "$f"; then cp image/sdk-overlay/goal/src/media.ts "$f" && echo "overlay: media.ts"; fi
# 12-07: 0.1.17's frames check took a text's size from the element owning its line, so an 84 px wordmark in an
# inline-block pill read as its card's 16 px and held a finished cut (round 53's motion job)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/frames.ts; \
    if ! grep -q 'inks.includes(t?.color)' "$f"; then cp image/sdk-overlay/goal/src/packs/frames.ts "$f" && echo "overlay: frames.ts"; fi
# 12-08: 0.1.17's checks didn't find a take a farm's manifest names from inside its job's folder ("work/footage/T.mp4"),
# so the takes' own words never vouched for a caption, and a word a second hearing wrote otherwise was an ERROR ("It's"
# heard as "Is she": five of round 69's six render ERRORs)
RUN f=/opt/raea/share/raea/sdk/goal/src/facts.ts; \
    if grep -q 'const rel = src.includes("/work/") ? src.slice' "$f"; then cp image/sdk-overlay/goal/src/facts.ts "$f" && echo "overlay: facts.ts"; fi
# 12-08: 0.1.17's captions check dropped every frame of more than three lines, so an end card coming in under a caption
# ended it early and a word said inside it was an ERROR (round 73's client D: "code SAVE60 for", sent back past 20 minutes)
RUN f=/opt/raea/share/raea/sdk/goal/src/packs/captions.ts; \
    if grep -q 'letters(text).length >= 4).length > BUSY) return' "$f"; then cp image/sdk-overlay/goal/src/packs/captions.ts "$f" && echo "overlay: captions.ts"; fi
# a solid's move and rotate take one [x, y, z] as well (12-08, round 75's 3D run: two renders refused at frame 0)
RUN f=/opt/raea/share/raea/sdk/render/src/solid.ts; \
    if grep -q 'args: finite("move", \[x, y, z\])' "$f"; then cp image/sdk-overlay/render/src/solid.ts "$f" && echo "overlay: solid.ts"; fi
# 12-09: take() and <Clip>: a clip's edges moved to where the check passes them, its length from them, its words given to
# the <Captions> inside it (video/src/take.tsx, words.tsx, captions.tsx and the exports). Agents typed clip seconds by
# hand and built each caption track's timing themselves: 40-80 faults at a cut's first look, most a word cut in two
RUN S=/opt/raea/share/raea/sdk; \
    if ! grep -q 'ClipWordsContext' "$S/video/src/words.tsx"; then \
      for f in video/src/take.tsx video/src/words.tsx video/src/captions.tsx video/src/index.ts video/package.json raea/src/index.tsx; do cp "image/sdk-overlay/$f" "$S/$f"; done && echo "overlay: take"; fi
# raea frame reads footage/faces.json as raea cut does (image/engine-overlay, by its path under share/raea/engine): a box
# has no raea-perceive, and frame read a still of the take with it and was refused (12-08, round 91)
RUN f=/opt/raea/share/raea/engine/cli/src/native.ts; \
    if ! grep -q 'const face = kept ? kept.face : faceAt(file, t)' "$f"; then cp image/engine-overlay/cli/src/native.ts "$f" && echo "overlay: native.ts"; fi
# the playable examples the playable guide names (sdk/guides/craft/motion/playable.md: examples/playables/star-catch.tsx),
# at the release's own tag, until a release carries them in share/raea (tools/release.sh). 12-08, rounds 63 and 64:
# both playable agents looked for them under /opt/raea (find, ls) and found nothing
RUN d=/opt/raea/share/raea/examples/playables; [ -d "$d" ] || { mkdir -p "$d" && for f in star-catch.tsx brick-rush.tsx; do \
      curl -fsSL -o "$d/$f" "https://raw.githubusercontent.com/$RAEA_REPO/v$RAEA_VERSION/examples/playables/$f"; done; } \
    && ls "$d"
COPY deploy/git deploy/git
COPY deploy/fly/start.sh image/fly-start.sh
# readable by raea whatever modes the files had where the image was built (12-03: a checkout made with umask 077 gave
# the entrypoint 711, and it re-runs itself as raea)
RUN chmod -R a+rX /opt/raea-cloud && chmod +x image/*.sh deploy/git/* \
    && ln -sf /opt/raea-cloud/image/raea.sh /usr/local/bin/raea \
    && ln -sf /opt/raea-cloud/deploy/git/repo.sh /usr/local/bin/raea-repo \
    && git lfs install --system --skip-repo > /dev/null

# the build, shown on GET /v1/health and raea cloud's /v1/admin/boxes, so which code a box runs is never a guess
ARG COMMIT=unknown
ARG DIRTY=false
RUN printf '{"commit":"%s","build":"%.12s","dirty":%s,"raea":"%s","image":"fly","built_at":"%s"}\n' \
      "$COMMIT" "$COMMIT" "$DIRTY" "$RAEA_VERSION" "$(date -u +%Y-%m-%dT%H:%M:%S+00:00)" > /opt/raea-cloud/BUILD.json

# RAEA_CLOUD_IDLE_STOP_MIN: the server exits when the box has been idle this long, and the Machine stops (idle.ts)
ENV HOME=/home/raea NODE_ENV=production PORT=8080 WGPU_BACKEND=vulkan RAEA_CLOUD_DEVICE=cpu RAEA_CLOUD_IDLE_STOP_MIN=10
EXPOSE 8080
ENTRYPOINT ["/opt/raea-cloud/image/fly-start.sh"]
