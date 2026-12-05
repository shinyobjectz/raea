# A raea cloud box as a Fly Machine (12-03: the boxes moved off Sprites, which ran at most 10 at once, read their disk
# in about 26 ms a read, and stopped at 8 cores and 16 GB). What deploy/sprites/setup.sh put on a Sprite is built in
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
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      ca-certificates curl git git-lfs zstd xz-utils bzip2 unzip procps less ripgrep openssl sudo python3 \
      libasound2t64 libfontconfig1 libvulkan1 mesa-vulkan-drivers vulkan-tools ffmpeg poppler-utils \
      xvfb x11vnc xdotool fonts-noto-color-emoji python3-opencv > /dev/null \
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
# OpenCV's YuNet face detector (232 KB, MIT), for image/faces.py: prep finds each take's faces and components/Framed.tsx
# crops on them (12-05: agents guessed each 9:16 crop and cut the speaker off at the edge)
RUN curl -fsSL -o /opt/yunet.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx \
    && python3 -c "import cv2; cv2.FaceDetectorYN.create('/opt/yunet.onnx', '', (640, 360))" && chmod +x image/faces.py
# raea's SDK files changed after the release the image installs (image/sdk-overlay, by their path under share/raea/sdk),
# only while the installed SDK still lacks them, so a release that has them keeps its own. 12-04: the one check (raea
# #335, docs/check.feature): goal/src whole (a render's check kept and reused, no critic, no clef, and no async spawn,
# which 0.1.17-rc4's goal.ts named-imported and raea's runtime hasn't got), <Captions /> in raea/video and raea, and
# the craft guides without judge, ask or self-graded beats. Every overlaid file differs from rc4 by that change alone
RUN if ! grep -q 'keptCheck' /opt/raea/share/raea/sdk/goal/src/run.ts; then \
      rm -rf /opt/raea/share/raea/sdk/goal/src && cp -R image/sdk-overlay/goal/src /opt/raea/share/raea/sdk/goal/src && \
      cp image/sdk-overlay/video/src/captions.tsx image/sdk-overlay/video/src/index.ts image/sdk-overlay/video/src/region.tsx image/sdk-overlay/video/src/zones.ts image/sdk-overlay/video/src/registry.tsx /opt/raea/share/raea/sdk/video/src/ && \
      cp image/sdk-overlay/video/package.json /opt/raea/share/raea/sdk/video/package.json && \
      cp image/sdk-overlay/raea/src/index.tsx /opt/raea/share/raea/sdk/raea/src/index.tsx && \
      cp -R image/sdk-overlay/guides/. /opt/raea/share/raea/sdk/guides/ && echo "overlay: one check"; \
    fi
# raea's CLI host file after the release (image/cli-overlay, share/raea/engine/cli/src): 12-04, raea cut keeps a take's
# jump cuts (raea #335), so a second cut on a take takes 0.5 s, not 43. It differs from rc4's by that change alone
RUN if ! grep -q 'jumpCuts' /opt/raea/share/raea/engine/cli/src/native.ts; then \
      cp image/cli-overlay/native.ts /opt/raea/share/raea/engine/cli/src/native.ts && echo "overlay: cut cache"; \
    fi
# and the AGENTS.md a project gets (raea #335's index.ts, which differs from rc4's in that text alone): 12-05, rc4's told
# box agents to use framing="face" (the farm refuses it: two Elfster cuts failed their first render), to make music in
# Tone.js (the skill says the generate tool) and to run raea check after each render (the render runs it once)
RUN if grep -q 'framing="face" keeps the' /opt/raea/share/raea/engine/cli/src/index.ts; then \
      cp image/cli-overlay/index.ts /opt/raea/share/raea/engine/cli/src/index.ts && echo "overlay: agents text"; \
    fi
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
