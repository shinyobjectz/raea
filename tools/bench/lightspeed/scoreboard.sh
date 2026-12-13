#!/bin/bash
# lightspeed's scoreboard (docs/lightspeed.feature): every row's newest value, target, gap and trend, ranked by gap
# weighted by feel. The harnesses that fill it are tools/bench/lightspeed/*.sh (all.sh runs them all); the table itself
# is scoreboard.jq beside this.
#   tools/bench/lightspeed/scoreboard.sh [--json]
HERE=$(cd "$(dirname "$0")" && pwd)
RESULTS=$HOME/Library/Logs/raea/lightspeed/results.jsonl
json=0
for a in "$@"; do [ "$a" = --json ] && json=1; done
EMPTY=$(mktemp "${TMPDIR:-/tmp}/scoreboard.XXXXXX")
trap 'rm -f "$EMPTY"' EXIT
[ -f "$RESULTS" ] || RESULTS=$EMPTY

if [ $json = 1 ]; then out=(--indent 1); else out=(-r); fi
jq -n "${out[@]}" -L "$HERE" --rawfile results "$RESULTS" --arg json $json -f "$HERE/scoreboard.jq"
