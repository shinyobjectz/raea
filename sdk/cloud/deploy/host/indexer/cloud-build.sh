#!/bin/bash
# Bundles the cloud indexer (../library.py runs it, the one indexer): raea cloud's indexer server and job
# runner (cloud-server.ts, cloud-cli.ts, cloud.ts, beside this) and the image's files into build/, stamped with the commit they're of. Then:
#   HOST_SSH=... sdk/cloud/deploy/host/host.sh indexer
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
app=$root/apps/app
# the app is this checkout's own apps/app, so what goes to the cloud is a commit: clean and on origin/main, as
# host.sh's (B002: it once bundled a salvage branch, and cloud words could become whisper-base)
git -C "$here" fetch -q origin main
[ -z "$(git -C "$root" status --porcelain -- apps/app "$here")" ] || { echo "cloud-build: apps/app or ${here#"$root"/} has changes: build a clean commit of main" >&2; exit 1; }
git -C "$here" merge-base --is-ancestor HEAD origin/main || { echo "cloud-build: $(git -C "$here" rev-parse --short=10 HEAD) isn't on origin/main" >&2; exit 1; }
# nothing left from an earlier build: host.sh sends what is here
rm -rf "$here/build"; mkdir -p "$here/build"
banner="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
for entry in "$here/cloud-server.ts:cloud-server.mjs" "$here/cloud-cli.ts:cloud-cli.mjs"; do
  (cd "$app" && npx esbuild "${entry%%:*}" --bundle --platform=node --format=esm --target=node24 --log-level=warning \
    --banner:js="$banner" --external:@huggingface/transformers --outfile="$here/build/${entry##*:}")
done
tf=$(node -p "require('$app/package.json').dependencies['@huggingface/transformers']")
printf '{"name":"raea-library-index-image","private":true,"type":"module","dependencies":{"@huggingface/transformers":"%s"}}\n' "$tf" >"$here/build/package.json"
# the image's one model by its zoo key (zoo/ids.tsv)
gemma=$(awk -F'\t' '$1 == "raea/embeddinggemma-2" && $2 == "hf" { print $4 }' "$root/zoo/ids.tsv")
[ -n "$gemma" ] || { echo "cloud-build: zoo/ids.tsv has no raea/embeddinggemma-2" >&2; exit 1; }
sed "s|@GEMMA@|$gemma|" "$here/warm.mjs" >"$here/build/warm.mjs"
git -C "$here" rev-parse HEAD >"$here/build/commit"
echo "built $(cat "$here/build/commit"): $(ls "$here/build" | tr '\n' ' ')"
