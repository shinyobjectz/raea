#!/bin/bash
# raea.app v3's start and cloud sign-in, headless (docs/app-v3.md, host/cloud.ts): the feed's host and the window with
# no key and no cloud workspace open on the Mac's own workspace (host/local-cloud, a scratch folder); then what the
# browser does for "Add a cloud workspace…" (start, raea cloud's page posting the session back as a form) is done with
# curl, the host keeps the session, and signing out forgets it. A test keychain service and file, never the real ones.
#   v3/signin-check.sh OUT.png        (run under antsy: antsy run --stall 2m --mem 6G -- v3/signin-check.sh ...)
set -u
here=$(cd "$(dirname "$0")" && pwd); app=$(dirname "$here"); repo=$(cd "$app/../.." && pwd -P)
out=$1
port=${V3_PORT:-7595}; hport=$((port + 10))
bin=${RAEA_PAGE_HOST_BIN:-$repo/target/release/raea-page-host}
cloud="$repo/apps/site/cloud/board-simple"
(cd "$app" && V3_TEST_KEY="" V3_TEST_WS="" V3_TEST_HASH="#/projects" V3_TEST_READY="" node v3/build.mjs) || exit 1
export RAEA_CLOUD_KEYCHAIN=raea-cloud-v3test RAEA_CLOUD_FILE="$here/out/cloud-test.json"
printf '[]' > "$RAEA_CLOUD_FILE"
rm -rf "${here:?}/out/signin-local-cloud"
(cd "$app" && RAEA_LOCAL_MIGRATE=0 RAEA_LOCAL_CLOUD="$here/out/signin-local-cloud" node host/node.ts --port $hport > "$here/out/node.log" 2>&1) &
node=$!
RAEA_PAGE_HOST=http://127.0.0.1:$hport RAEA_PAGE_MCP_PORT=$port RAEA_AUDIO_MUTE=1 "$bin" "$here/out/app.js" --css "$here/out/app.css" --root "$cloud/dist" --size 1440x900 > "$here/out/host.log" 2>&1 &
win=$!
cleanup() {
  curl -s -m 3 -X POST "http://127.0.0.1:$hport/host/cloud" -H 'content-type: application/json' -d '{"op":"signout","workspace":"northwind"}' > /dev/null
  kill $win $node 2>/dev/null
}
trap cleanup EXIT
mcp() { curl -s -m 3 -X POST "http://127.0.0.1:$port/mcp" -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":{}}}"; }
fail() { echo "FAIL $*"; grep -v "wgpu\|simplecss\|fontdb\|woff" "$here/out/host.log" | tail -5; tail -3 "$here/out/node.log"; exit 1; }
for i in $(seq 1 300); do mcp state | grep -q frame && break; kill -0 $win 2>/dev/null || fail "the window died"; done
# with nothing signed in, the Mac's own workspace: its Projects board, from raea cloud's Worker on this host
up=""; for i in $(seq 1 300); do mcp ui | grep -q rail-ws && [ -s "$here/out/signin-local-cloud/key" ] && { up=1; break; }; kill -0 $win 2>/dev/null || break; done
mcp frame_png | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).result?.content?.find(c=>c.type==="image")?.data;if(d)require("fs").writeFileSync(process.argv[1],Buffer.from(d,"base64"))})' "$out"
[ -n "$up" ] || fail "the Mac's workspace never opened"
[ -s "$here/out/signin-local-cloud/key" ] || fail "the local cloud never started (no key in its folder)"
echo "ok no sign-in needed: the window opened on the Mac's own workspace ($out)"
url=$(curl -s --retry 60 --retry-connrefused --retry-delay 1 --retry-max-time 60 -X POST "http://127.0.0.1:$hport/host/cloud" -H 'content-type: application/json' -d '{"op":"start"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).url')
state=${url##*state=}
[ ${#state} -ge 16 ] || fail "no state in $url"
code=$(curl -s -o "$here/out/signin.html" -w '%{http_code}' -X POST "http://127.0.0.1:$hport/host/cloud-signin" -H 'origin: https://app.raea.cloud' --data-urlencode "state=$state" --data-urlencode "session=$(printf 'A%.0s' $(seq 1 48))" --data-urlencode workspace=northwind --data-urlencode email=test@example.com)
[ "$code" = 200 ] || fail "the form post answered $code"
echo "ok the host kept the session ($(grep -o 'raea.app is signed in' "$here/out/signin.html"))"
curl -s -X POST "http://127.0.0.1:$hport/host/cloud" -H 'content-type: application/json' -d '{"op":"sessions"}' | grep -q '"northwind"' || fail "the session isn't listed"
curl -s -X POST "http://127.0.0.1:$hport/host/cloud" -H 'content-type: application/json' -d '{"op":"signout","workspace":"northwind"}' > /dev/null
[ "$(cat "$RAEA_CLOUD_FILE")" = "[]" ] || fail "signing out left the workspace listed"
security find-generic-password -s "$RAEA_CLOUD_KEYCHAIN" -a session:northwind > /dev/null 2>&1 && fail "the signed-out session is still in the keychain"
echo "ok signed out: nothing left in the keychain"
