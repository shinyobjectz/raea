#!/bin/bash
# raea.app v3 in a headless window: build with a test key, open ROUTE, wait until SELECTOR draws, write OUT.png.
#   v3/check.sh ROUTE SELECTOR OUT WORKSPACE        e.g. v3/check.sh '#/projects' '.card' /tmp/projects.png my-workspace
# V3_SETTLE=N waits N more MCP round trips before the frame; V3_CLICK=SEL clicks the first element SEL matches once it draws. Run it under antsy (antsy run --stall 2m --mem 6G -- v3/check.sh ...). RAEA_PAGE_HOST_BIN: another page-host build.
set -u
here=$(cd "$(dirname "$0")" && pwd); app=$(dirname "$here"); repo=$(cd "$app/../.." && pwd -P)
route=$1 ready=$2 out=$3 ws=${4:?usage: v3/check.sh ROUTE SELECTOR OUT WORKSPACE (the cloud workspace to open: its id)}
port=${V3_PORT:-7593}
bin=${RAEA_PAGE_HOST_BIN:-$repo/target/release/raea-page-host}
cloud="${V3_CLOUD:-$repo/apps/site/cloud/board-simple}"
key=$(security find-generic-password -s raea-cloud-prod-staff-key -w)
(cd "$app" && V3_TEST_KEY="$key" V3_TEST_WS="$ws" V3_TEST_HASH="$route" V3_TEST_READY="$ready" node v3/build.mjs) || exit 1
log="$here/out/host.log"
# V3_HOST=1: the feed's host behind the window (its /host/*: cloud videos' files, the Mac's own workspace "mac"), a
# scratch media cache and local cloud (V3_LOCAL_CLOUD: another folder; V3_MIGRATE=1 moves v2's workspaces into it)
node=""
if [ -n "${V3_HOST:-}" ]; then
  hport=$((port + 10))
  (cd "$app" && RAEA_LOCAL_MIGRATE="${V3_MIGRATE:-0}" RAEA_CLOUD_MEDIA="$here/out/media" RAEA_LOCAL_CLOUD="${V3_LOCAL_CLOUD:-$here/out/local-cloud}" exec node host/node.ts --port $hport) > "$here/out/node.log" 2>&1 &
  node=$!
  export RAEA_PAGE_HOST=http://127.0.0.1:$hport
fi
RAEA_PAGE_MCP_PORT=$port RAEA_AUDIO_MUTE=1 "$bin" "$here/out/app.js" --css "$here/out/app.css" --root "$cloud/dist:$app/public" --size 1440x900 > "$log" 2>&1 &
host=$!
trap 'kill $host $node 2>/dev/null' EXIT
mcp() { curl -s -m 3 -X POST "http://127.0.0.1:$port/mcp" -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":{}}}"; }
# up, then ready: each poll is one MCP round trip, and a dead window ends the wait
for i in $(seq 1 300); do mcp state | grep -q frame && break; kill -0 $host 2>/dev/null || { cat "$log"; exit 1; }; done
ok=""
for i in $(seq 1 600); do mcp ui | grep -q v3-ready && { ok=1; break; }; kill -0 $host 2>/dev/null || break; done
# V3_UNTIL="sel=n": wait until the probe (V3_PROBE must list sel) reads that, e.g. "video[src^='file:']=1"
if [ -n "${V3_UNTIL:-}" ]; then
  for i in $(seq 1 3000); do mcp ui | grep -qF "v3-probe:$V3_UNTIL" && { echo "until: $V3_UNTIL"; break; }; kill -0 $host 2>/dev/null || break; done
fi
# V3_SETTLE=N: N more round trips to the window before the frame (media decoding, late fetches)
for i in $(seq 1 "${V3_SETTLE:-0}"); do mcp state > /dev/null; done
mcp frame_png | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).result?.content?.find(c=>c.type==="image")?.data;if(!d){console.log("no image");process.exit(1)}require("fs").writeFileSync(process.argv[1],Buffer.from(d,"base64"))})' "$out"
[ -n "${V3_UI:-}" ] && node "$here/ui.mjs" $port
grep -v "wgpu\|^raea-page-host: \(mcp\|brp\)\|simplecss" "$log" | tail -8
[ -n "$ok" ] && echo "ready: $out" || { echo "never ready ($ready): $out"; exit 1; }
