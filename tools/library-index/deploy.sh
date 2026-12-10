#!/bin/bash
# Builds and deploys raea-indexer, the cloud indexer (src/index.ts, Dockerfile; docs/libraries.feature LB6), to raea's
# Cloudflare account: job.mjs is the desktop's indexer (apps/app host/library/job.ts) bundled for Node, with
# transformers.js left to npm in the image. Deploy this before raea-api, which binds its LibraryIndexer by name.
# Needs Docker (the image is built for linux/amd64). RAEA_APP bundles another checkout of apps/app.
#   tools/library-index/deploy.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app=$(cd "${RAEA_APP:-$here/../../apps/app}" && pwd)
build="$here/build"; rm -rf "$build"; mkdir -p "$build"

banner="import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);"
(cd "$app" && npx esbuild host/library/job.ts --bundle --platform=node --format=esm --target=node24 --log-level=warning \
  --banner:js="$banner" --external:@huggingface/transformers --outfile="$build/job.mjs")
tf=$(node -p "require('$app/package.json').dependencies['@huggingface/transformers']")
printf '{"name":"raea-indexer-image","private":true,"type":"module","dependencies":{"@huggingface/transformers":"%s"}}\n' "$tf" >"$build/package.json"
cat >"$build/warm.mjs" <<'JS'
// the image's build step: EmbeddingGemma 2's and Whisper's weights into RAEA_MODELS, loaded once to show they work
const tf = await import("@huggingface/transformers")
tf.env.cacheDir = process.env.RAEA_MODELS
const id = "@GEMMA@"
await tf.AutoProcessor.from_pretrained(id)
await tf.AutoModel.from_pretrained(id, { dtype: "q8", device: "cpu" })
// a GPU's precisions too: downloaded here (a build has no GPU), loaded on the GPU when the indexer starts
for (const dtype of (process.env.WARM_DTYPES ?? "q8").split(",").filter((d) => d !== "q8"))
  await tf.AutoModel.from_pretrained(id, { dtype, device: "cpu" }).catch((e) => console.log(`${dtype} weights kept; not loadable on a CPU: ${e.message.slice(0, 120)}`))
const asr = await tf.pipeline("automatic-speech-recognition", "@WHISPER@", { dtype: "q8", device: "cpu" })
await asr(new Float32Array(16000), { return_timestamps: true })
console.log("weights ready")
JS
# its two models by their zoo keys (zoo/ids.tsv)
python3 - "$build/warm.mjs" "$here/../../zoo/python" <<'PY'
import sys
sys.path.insert(0, sys.argv[2])
import zoo_ids
t = open(sys.argv[1]).read().replace("@GEMMA@", zoo_ids.IDS["raea/embeddinggemma-2"]["hf"]).replace("@WHISPER@", zoo_ids.IDS["raea/whisper-base"]["hf"])
open(sys.argv[1], "w").write(t)
PY
cd "$here"
# colima's daemon when Docker's default socket isn't there
[ -n "${DOCKER_HOST:-}" ] || [ -S /var/run/docker.sock ] || { [ -S ~/.colima/default/docker.sock ] && export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock; }
[ -d node_modules ] || pnpm install --silent
npx wrangler deploy
