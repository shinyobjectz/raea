# The computer an agent works on: a virtual machine of its own on its workspace's server, there while its project is at
# work (deploy/host/agents.py starts it). Built on the server from sdk/cloud (deploy/host/host.sh agent). raea isn't in it:
# the server's own build is mounted at /opt/raea, so a new raea needs no new image. The project's home is a folder of the
# server's, mounted at /home/raea.

# The game kit tools (integrations/decompose): raea-decompose built from raea's source at DECOMPOSE_REV, the last commit
# that changed integrations/decompose (host.sh finds it), so an image whose commit didn't change them reuses this stage
FROM rust:1.99.1-bookworm AS decompose
ARG RAEA_REPO=shinyobjectz/raea
ARG DECOMPOSE_REV
RUN : "${DECOMPOSE_REV:?--build-arg DECOMPOSE_REV (host.sh agent sets it)}" \
    && git init -q /src && cd /src && git fetch -q --depth 1 "https://github.com/$RAEA_REPO" "$DECOMPOSE_REV" \
    && git -c filter.lfs.smudge= -c filter.lfs.process= -c filter.lfs.required=false checkout -q FETCH_HEAD \
    && cargo build --release --locked -p raea-decompose && ./target/release/raea-decompose --help 2>&1 | grep -q usage

FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive

# what setup.sh installed: raea's runtime libraries and Mesa's lavapipe (it draws previews on its CPU; its renders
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

# the agent's user, uid 1000 as the image's entrypoint expects
# raea is no sudoer (it was, with no password, "for an agent that needs a package": every run was root when it chose,
# B068; of 10,358 shell commands in two computers' Claude transcripts none named sudo, apt or pip). What a run needs is
# installed above
RUN (userdel -r ubuntu 2> /dev/null || true) && useradd -m -u 1000 -s /bin/bash raea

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
COPY deploy/git deploy/git
COPY deploy/host/agent/start.sh image/start.sh
# readable by raea whatever modes the files had where the image was built (12-03: a checkout made with umask 077 gave
# the entrypoint 711, and it re-runs itself as raea)
RUN chmod -R a+rX /opt/raea-cloud && chmod +x image/*.sh deploy/git/* \
    && ln -sf /opt/raea-cloud/image/raea.sh /usr/local/bin/raea \
    && ln -sf /opt/raea-cloud/deploy/git/repo.sh /usr/local/bin/raea-repo \
    && git lfs install --system --skip-repo > /dev/null

ENV HOME=/home/raea NODE_ENV=production PORT=8080 WGPU_BACKEND=vulkan RAEA_CLOUD_DEVICE=cpu
EXPOSE 8080
ENTRYPOINT ["/opt/raea-cloud/image/start.sh"]
