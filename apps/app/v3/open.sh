#!/bin/bash
# raea.app v3 in a window of its own (docs/app-v3.md): v3's bundle (raea cloud's dashboard in raea's window) on this
# worktree's host (host/node.ts, so /host/cloud signs in to cloud workspaces), in the installed raea.app's window
# (raea-window, raea-page-host --window). The first screen asks to sign in with the browser; the workspace dropdown
# above + opens the others. Closing the window ends the host.
#   v3/open.sh                     a window on screen
#   V3_HEADLESS=1 v3/open.sh       the same with no window (target/release/raea-page-host), until ^C: for checks
# RAEA_APP: another raea.app (default /Applications/raea.app).
set -u
here=$(cd "$(dirname "$0")" && pwd); app=$(dirname "$here"); repo=$(cd "$app/../.." && pwd -P)
cloud="$repo/apps/site/cloud/board-simple"
(cd "$app" && V3_TEST_KEY="" V3_TEST_WS="" V3_TEST_HASH="" V3_TEST_READY="" node v3/build.mjs) || exit 1
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
logs="$here/out"
(cd "$app" && exec node host/node.ts --port "$port") > "$logs/node.log" 2>&1 &
host=$!
trap 'kill $host 2>/dev/null' EXIT
export RAEA_PAGE_HOST="http://127.0.0.1:$port" RAEA_PAGE_MCP_PORT="${RAEA_PAGE_MCP_PORT:-0}"
if [ -n "${V3_HEADLESS:-}" ]; then
  win="$repo/target/release/raea-page-host"; flags=()
else
  win="${RAEA_APP:-/Applications/raea.app}/Contents/MacOS/raea-window"; flags=(--window --title "raea v3" --chrome inset)
fi
[ -x "$win" ] || { echo "no window at $win"; exit 1; }
echo "raea v3: host http://127.0.0.1:$port, logs $logs/node.log and $logs/window.log"
"$win" "$here/out/app.js" --css "$here/out/app.css" --root "$cloud/dist" --size 1440x900 ${flags[@]+"${flags[@]}"} > "$logs/window.log" 2>&1
