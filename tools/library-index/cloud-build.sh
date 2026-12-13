#!/bin/bash
# Bundles raea cloud's indexer server (cloud-server.ts, cloud.ts, the desktop's indexFile) and the cloud indexer's
# image files into build/, for sdk/cloud/deploy/modal/ingest.py's indexer. Then:
#   MODAL_PROFILE=raea uvx --from modal modal deploy sdk/cloud/deploy/modal/ingest.py
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app=$(cd "$here/../../apps/app" && pwd)
# the app is this checkout's own apps/app, so what goes to the cloud is a commit: clean and on origin/main, as
# ingest.py's stamp checks too (B002: it once bundled a salvage branch, and cloud words could become whisper-base)
git -C "$here" fetch -q origin main
[ -z "$(git -C "$here" status --porcelain -- ../../apps/app .)" ] || { echo "cloud-build: apps/app or tools/library-index has changes: build a clean commit of main" >&2; exit 1; }
git -C "$here" merge-base --is-ancestor HEAD origin/main || { echo "cloud-build: $(git -C "$here" rev-parse --short=10 HEAD) isn't on origin/main" >&2; exit 1; }
mkdir -p "$here/build"
banner=$(sed -n 's/^banner="\(.*\)"$/\1/p' "$here/deploy.sh")
for entry in "host/library/job.ts:job.mjs" "../../tools/library-index/cloud-server.ts:cloud-server.mjs" "../../tools/library-index/cloud-cli.ts:cloud-cli.mjs"; do
  (cd "$app" && npx esbuild "${entry%%:*}" --bundle --platform=node --format=esm --target=node24 --log-level=warning \
    --banner:js="$banner" --external:@huggingface/transformers --outfile="$here/build/${entry##*:}")
done
tf=$(node -p "require('$app/package.json').dependencies['@huggingface/transformers']")
printf '{"name":"raea-indexer-image","private":true,"type":"module","dependencies":{"@huggingface/transformers":"%s"}}\n' "$tf" >"$here/build/package.json"
sed -n '/^cat >"\$build\/warm.mjs" <<.JS.$/,/^JS$/p' "$here/deploy.sh" | sed '1d;$d' >"$here/build/warm.mjs"
echo "built: $(ls "$here/build" | tr '\n' ' ')"
# the GPU's Dockerfile (ingest.py with RAEA_INDEX_GPU): the CUDA base written in, since Modal's Dockerfile builds don't
# take a build argument in FROM. onnxruntime-node 1.30's CUDA provider links CUDA 13 and cuDNN 9
sed -e 's|^ARG BASE=ubuntu:24.04$|ARG BASE=nvidia/cuda:13.0.3-cudnn-runtime-ubuntu24.04|' -e 's|^ARG WARM_DTYPES=q8$|ARG WARM_DTYPES=q8,fp16|' "$here/Dockerfile" >"$here/build/Dockerfile.gpu"
grep -q "nvidia/cuda" "$here/build/Dockerfile.gpu" || { echo "cloud-build: the GPU Dockerfile has no CUDA base" >&2; exit 1; }
