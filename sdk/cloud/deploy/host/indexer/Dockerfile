# The library's indexer and its search words, on each server (../library.py): the desktop's own indexer (apps/app
# host/library) on Node, with ffmpeg (raea-media.sh's media verbs) and EmbeddingGemma 2's weights. Built on the server
# by ../update.sh from a commit of main, its context the repo's root, so it is never some checkout's apps/app. What's
# said is Whisper large-v3 on Groq and nothing else (RAEA_LIBRARY_WORDS=groq: without its pass the job fails).
FROM node:24-bookworm-slim AS bundle
WORKDIR /src
RUN npm install -g --no-audit --no-fund esbuild@0.28.2
COPY zoo/ids.tsv zoo/
COPY sdk/video/src/heard.ts sdk/video/src/
COPY apps/app/package.json apps/app/
COPY apps/app/src/lib apps/app/src/lib
COPY apps/app/host apps/app/host
COPY sdk/cloud/deploy/host/indexer sdk/cloud/deploy/host/indexer
RUN sh sdk/cloud/deploy/host/indexer/bundle.sh /out

FROM ubuntu:24.04
ARG NODE=v24.22.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils ffmpeg poppler-utils && rm -rf /var/lib/apt/lists/* \
 && curl -sfL https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz | tar -xJ -C /opt \
 && ln -s /opt/node-$NODE-linux-x64/bin/node /usr/local/bin/node && ln -s /opt/node-$NODE-linux-x64/bin/npm /usr/local/bin/npm
WORKDIR /app
COPY --from=bundle /out/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
# the weights in the image, so a job starts in seconds rather than downloading ~1 GB
COPY --from=bundle /out/warm.mjs ./
RUN RAEA_MODELS=/models node warm.mjs
COPY --chmod=755 sdk/cloud/deploy/host/indexer/raea-media.sh ./
COPY --from=bundle /out/cloud-cli.mjs /out/cloud-server.mjs ./
ENV RAEA_MODELS=/models RAEA_LIBRARY_WORDS=groq RAEA_BIN=/app/raea-media.sh HOME=/tmp
