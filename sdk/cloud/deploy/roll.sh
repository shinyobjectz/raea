#!/bin/bash
# Main's newest build put on every workspace's server (docs/system/map.md, "Services and what builds them"). A server uses
# it from its next job and its next agent on; what's running stays on the build it started with, so nothing is cut off.
#
#   deploy/roll.sh           each server that isn't on it yet; exits 1 naming any that couldn't take it
#   deploy/roll.sh list      what each server runs
#
# RAEA_ROLL_PASS is the pass the servers' door takes for this alone (door.ts rollPass; deploy/host/connect.sh 1 roll).
set -euo pipefail
REPO=shinyobjectz/raea
door=https://raea-host-door.shane-6d4.workers.dev
: "${RAEA_ROLL_PASS:?the servers door takes a build only with it}"
ask() { printf 'header = "authorization: Bearer %s"\n' "$RAEA_ROLL_PASS" | curl -fsS -K - --retry 3 --retry-all-errors -m 900 "$@"; }
list=$(ask "$door/v1/servers")
[ "${1:-}" != list ] || { echo "$list"; exit; }
commit=$(gh run list -R "$REPO" -w main.yml --branch main --status success --limit 1 --json headSha,databaseId -q '.[0] | "\(.headSha) \(.databaseId)"')
[ -n "$commit" ] || { echo "roll: no main build" >&2; exit 2; }
run=${commit#* } short=${commit:0:10}
behind=$(python3 -c 'import json, sys; print(*(s["server"] for s in json.loads(sys.argv[1])["servers"] if s["commit"] != sys.argv[2]))' "$list" "$short")
[ -n "$behind" ] || { echo "roll: every server is on $short"; exit; }
dir=$(mktemp -d)
trap 'rm -rf "${dir:?}"' EXIT
gh run download -R "$REPO" "$run" -n raea-linux -D "$dir"
archive=$(ls "$dir"/raea-*-linux-x86_64.tar.gz)
oid=$(cut -d' ' -f1 "$archive.sha256") size=$(wc -c < "$archive" | tr -d ' ')
version=$(basename "$archive" -linux-x86_64.tar.gz) part=$((64 << 20))
split -b "$part" -a 4 "$archive" "$dir/part."
put() {
  local at=0 f
  for f in "$dir"/part.*; do
    ask -X PUT -T "$f" "$door/v1/servers/$1/v1/blobs/$oid?size=$size&at=$at" > /dev/null || return 1
    at=$((at + $(wc -c < "$f")))
  done
  ask -X POST "$door/v1/servers/$1/v1/builds/${version#raea-}?oid=$oid" > /dev/null
}
failed=""
for n in $behind; do
  if put "$n"; then echo "roll: server $n is on $short"; else failed+=" $n"; echo "roll: server $n didn't take $short" >&2; fi
done
[ -z "$failed" ]
