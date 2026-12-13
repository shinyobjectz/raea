# raea's cloud indexer image (sdk/cloud/deploy/modal/ingest.py, the one indexer): Node, ffmpeg (raea-media.sh's media
# verbs) and EmbeddingGemma 2's weights, with the desktop's indexer bundled by cloud-build.sh into build/ (job.mjs:
# apps/app host/library/job.ts, raea-api's library jobs; cloud-cli.mjs and cloud-server.mjs: raea cloud's). What's said
# is Whisper large-v3 on Groq and nothing else (RAEA_LIBRARY_WORDS=groq: a container without its Groq key fails the job).
# BASE: the image under it, a CUDA one for a GPU; WARM_DTYPES: the precisions of EmbeddingGemma 2's weights baked in
# (q8 for a CPU, fp16 for a GPU). Modal's builds don't read a build argument in FROM, so cloud-build.sh writes both
# into build/Dockerfile.gpu
ARG BASE=ubuntu:24.04
FROM ${BASE}
ARG WARM_DTYPES=q8
ARG NODE=v24.22.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils ffmpeg && rm -rf /var/lib/apt/lists/* \
 && curl -sfL https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz | tar -xJ -C /opt \
 && ln -s /opt/node-$NODE-linux-x64/bin/node /usr/local/bin/node && ln -s /opt/node-$NODE-linux-x64/bin/npm /usr/local/bin/npm
WORKDIR /app
COPY build/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
# the weights in the image, so a job starts in seconds rather than downloading ~1 GB
COPY build/warm.mjs ./
RUN RAEA_MODELS=/models WARM_DTYPES=$WARM_DTYPES node warm.mjs
COPY raea-media.sh build/job.mjs ./
ENV RAEA_MODELS=/models RAEA_LIBRARY_WORDS=groq RAEA_BIN=/app/raea-media.sh HOME=/tmp
