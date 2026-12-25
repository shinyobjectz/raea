#!/bin/sh
# The indexer's two programs, each one file, and what its image installs and warms: bundle.sh OUT, from the repo's root,
# with esbuild on the path (the Dockerfile's first stage).
set -eu
here=sdk/cloud/deploy/host/indexer out=${1:?a folder}
mkdir -p "$out"
banner="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
for entry in cloud-cli cloud-server; do
  esbuild "$here/$entry.ts" --bundle --platform=node --format=esm --target=node24 --log-level=warning "--banner:js=$banner" \
    --alias:@raea/video/heard=./sdk/video/src/heard.ts --external:@huggingface/transformers --outfile="$out/$entry.mjs"
done
tf=$(node -p 'require("./apps/app/package.json").dependencies["@huggingface/transformers"]')
printf '{"name":"raea-library-index-image","private":true,"type":"module","dependencies":{"@huggingface/transformers":"%s"}}\n' "$tf" > "$out/package.json"
# the image's one model by its zoo key
gemma=$(awk -F'\t' '$1 == "raea/embeddinggemma-2" && $2 == "hf" { print $4 }' zoo/ids.tsv)
[ -n "$gemma" ] || { echo "bundle: zoo/ids.tsv has no raea/embeddinggemma-2" >&2; exit 1; }
sed "s|@GEMMA@|$gemma|" "$here/warm.mjs" > "$out/warm.mjs"
