#!/bin/bash
# Bundles the cloud indexer (sdk/cloud/deploy/modal/ingest.py, the one indexer): raea cloud's indexer server and job
# runner (cloud-server.ts, cloud-cli.ts, cloud.ts), raea-api's library job runner (apps/app host/library/job.ts) and the
# image's files into build/, stamped with the commit they're of. Then:
#   MODAL_PROFILE=raea uvx --from modal modal deploy sdk/cloud/deploy/modal/ingest.py
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app=$(cd "$here/../../apps/app" && pwd)
# the app is this checkout's own apps/app, so what goes to the cloud is a commit: clean and on origin/main, as
# ingest.py's stamp checks too (B002: it once bundled a salvage branch, and cloud words could become whisper-base)
git -C "$here" fetch -q origin main
[ -z "$(git -C "$here" status --porcelain -- ../../apps/app .)" ] || { echo "cloud-build: apps/app or tools/library-index has changes: build a clean commit of main" >&2; exit 1; }
git -C "$here" merge-base --is-ancestor HEAD origin/main || { echo "cloud-build: $(git -C "$here" rev-parse --short=10 HEAD) isn't on origin/main" >&2; exit 1; }
# nothing left from an earlier build: ingest.py ships what is here, and checks build/commit is the commit it deploys
rm -rf "$here/build"; mkdir -p "$here/build"
banner="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
for entry in "host/library/job.ts:job.mjs" "../../tools/library-index/cloud-server.ts:cloud-server.mjs" "../../tools/library-index/cloud-cli.ts:cloud-cli.mjs"; do
  (cd "$app" && npx esbuild "${entry%%:*}" --bundle --platform=node --format=esm --target=node24 --log-level=warning \
    --banner:js="$banner" --external:@huggingface/transformers --outfile="$here/build/${entry##*:}")
done
tf=$(node -p "require('$app/package.json').dependencies['@huggingface/transformers']")
printf '{"name":"raea-library-index-image","private":true,"type":"module","dependencies":{"@huggingface/transformers":"%s"}}\n' "$tf" >"$here/build/package.json"
# the image's one model by its zoo key (zoo/ids.tsv)
gemma=$(awk -F'\t' '$1 == "raea/embeddinggemma-2" && $2 == "hf" { print $4 }' "$here/../../zoo/ids.tsv")
[ -n "$gemma" ] || { echo "cloud-build: zoo/ids.tsv has no raea/embeddinggemma-2" >&2; exit 1; }
sed "s|@GEMMA@|$gemma|" "$here/warm.mjs" >"$here/build/warm.mjs"
# the GPU's Dockerfile (ingest.py with RAEA_INDEX_GPU): the CUDA base written in, since Modal's Dockerfile builds don't
# take a build argument in FROM. onnxruntime-node 1.30's CUDA provider links CUDA 13 and cuDNN 9
sed -e 's|^ARG BASE=ubuntu:24.04$|ARG BASE=nvidia/cuda:13.0.3-cudnn-runtime-ubuntu24.04|' -e 's|^ARG WARM_DTYPES=q8$|ARG WARM_DTYPES=q8,fp16|' "$here/Dockerfile" >"$here/build/Dockerfile.gpu"
grep -q "nvidia/cuda" "$here/build/Dockerfile.gpu" || { echo "cloud-build: the GPU Dockerfile has no CUDA base" >&2; exit 1; }
git -C "$here" rev-parse HEAD >"$here/build/commit"
echo "built $(cat "$here/build/commit"): $(ls "$here/build" | tr '\n' ' ')"
