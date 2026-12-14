# A raea cloud box as a Fly Machine (12-03: the boxes moved off Sprites, which ran at most 10 at once, read their disk
# in about 26 ms a read, and stopped at 8 cores and 16 GB). What a Sprite's setup script installed is built in
# here once: Ubuntu as the Sprites ran it, raea's Linux release, Node, Chrome for the Google sign-in, ffmpeg, the PDF
# tools and brand faces, the ACP agents and sdk/cloud's server. The home folder (/home/raea: the agents' sign-ins,
# ~/.raea-cloud.env, ~/work) is the Machine's volume, so a new image changes the programs and keeps everything else.
# deploy/fly/box.sh builds it from sdk/cloud:
#
#   fly deploy --build-only --push -c deploy/fly/image.toml --build-arg RAEA_VERSION=0.1.17-rc3 ...

# The game kit tools (integrations/decompose): raea-decompose built from raea's source at DECOMPOSE_REV, the last commit
# that changed integrations/decompose (box.sh finds it), so an image whose commit didn't change them reuses this stage
FROM rust:1.99.1-bookworm AS decompose
ARG RAEA_REPO=shinyobjectz/raea
ARG DECOMPOSE_REV
RUN : "${DECOMPOSE_REV:?--build-arg DECOMPOSE_REV (deploy/fly/box.sh image sets it)}" \
    && git init -q /src && cd /src && git fetch -q --depth 1 "https://github.com/$RAEA_REPO" "$DECOMPOSE_REV" \
    && git -c filter.lfs.smudge= -c filter.lfs.process= -c filter.lfs.required=false checkout -q FETCH_HEAD \
    && cargo build --release --locked -p raea-decompose && ./target/release/raea-decompose --help 2>&1 | grep -q usage

FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive

# what setup.sh installed: raea's runtime libraries and Mesa's lavapipe (the box draws previews on its CPU; its renders
# go to the farm), ffmpeg and the PDF tools (12-02: every agent installed them itself at each project's start), Python
# (the footage prep's transcript file), the sign-in browser's display, and sudo for start.sh, which runs as root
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
# raea is no sudoer (it was, with no password, "for an agent that needs a package": every run was root when it chose,
# B068; of 10,358 shell commands in two boxes' Claude transcripts none named sudo, apt or pip). What a run needs is
# installed above
RUN (userdel -r ubuntu 2> /dev/null || true) && useradd -m -u 1000 -s /bin/bash raea \
    && ln -s /home/raea /home/sprite

# raea, checked against its .sha256: the main build of this image's commit when build/ holds one (made by
# .github/workflows/main.yml from that commit; box.sh image takes it), else the release RAEA_VERSION names. A main
# build's share/raea is that commit's SDK and engine sources, so nothing is laid over it: the box runs main as it is
ARG RAEA_VERSION
ARG RAEA_REPO=shinyobjectz/raea
COPY build/ /tmp/raea-build/
RUN set -e; cd /tmp/raea-build; f=$(ls raea-*-linux-x86_64.tar.gz 2> /dev/null | head -1); \
    if [ -z "$f" ]; then : "${RAEA_VERSION:?--build-arg RAEA_VERSION, or a main build in build/}"; f=raea-$RAEA_VERSION-linux-x86_64.tar.gz; \
      u=https://github.com/$RAEA_REPO/releases/download/v$RAEA_VERSION; curl -fsSL -o $f "$u/$f" && curl -fsSL -o $f.sha256 "$u/$f.sha256"; fi; \
    sha256sum -c --quiet $f.sha256 && mkdir -p /opt/raea && tar -xzf $f -C /opt/raea --strip-components=1 \
    && cd / && rm -rf /tmp/raea-build && /opt/raea/bin/raea --version

# raea-game-kit and raea-game-fetch: a mobile game's Android build fetched and taken apart into a kit (3D models, art,
# sounds, data tables) an ad is built from (12-13: a decomposed-ads run found none and built from store screenshots,
# B091). apkeep downloads the build, pinned to its release's binary by sha256
ARG APKEEP=1.1.0
ARG APKEEP_SHA256=badd7ad9fa7d2f32abe01eaf33b7ff086361a95bbc000a33bf44b630d4bf2140
RUN curl -fsSL -o /usr/local/bin/apkeep "https://github.com/EFForg/apkeep/releases/download/$APKEEP/apkeep-x86_64-unknown-linux-gnu" \
    && echo "$APKEEP_SHA256  /usr/local/bin/apkeep" | sha256sum -c --quiet && chmod 755 /usr/local/bin/apkeep
COPY --from=decompose /src/target/release/raea-decompose /usr/local/bin/raea-decompose
COPY --from=decompose --chmod=755 /src/integrations/decompose/tools/game-kit.sh /usr/local/bin/raea-game-kit
COPY --from=decompose --chmod=755 /src/integrations/decompose/tools/game-fetch.sh /usr/local/bin/raea-game-fetch
RUN raea-game-kit --help > /dev/null && apkeep --version && { raea-decompose export 2>&1 | grep -q usage; }

WORKDIR /opt/raea-cloud
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit --loglevel=error
# the agents, by ACP registry id, each as server/agents.pin.json pins it (never the registry's latest: B083, a new
# Antigravity there broke every Gemini run), with the server they're started by (agents.ts reads its neighbours)
COPY server server
ARG AGENTS="antigravity-acp claude-acp codex-acp kimi-code"
RUN node server/agents.ts install $AGENTS
COPY src src
COPY image image
# OpenCV's YuNet face detector (232 KB, MIT), for image/faces.py: prep writes where each take's faces are
# (footage/faces.json), a fact the agent frames by (12-05: agents guessed each 9:16 crop and cut the speaker off)
RUN curl -fsSL -o /opt/yunet.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx \
    && python3 -c "import cv2; cv2.FaceDetectorYN.create('/opt/yunet.onnx', '', (640, 360))" && chmod +x image/faces.py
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
