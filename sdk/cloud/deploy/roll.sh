#!/bin/bash
# Move raea cloud onto one commit of main: the farm and every box (docs/system/map.md, "Services and what builds
# them"). A box hands its renders only to a farm on its own raea (server/offload.ts otherRaea), and a main build's
# version names its commit, so the two move together or renders stop. A box moves only while it's idle (fly/busy.sh
# says what that is), and nothing moves while any box is working at the start. Each box's home is on its volume, so a
# box stopped for its new image loses nothing. New boxes copy a healthy box's image (raea-platform's fleet.ts).
#
#   ROLL_DRY=1 deploy/roll.sh   what it would move, or which boxes are working, moving nothing
#   deploy/roll.sh [COMMIT]     COMMIT (default: main's newest commit with a main build) onto the farm and every box;
#                               exits 0 having moved everything, or with nothing to move, 3 when a box is working and
#                               4 when one did not answer (it says which, and whether the rest moved; the next run
#                               goes on). From sdk/cloud, with fly
#                               and modal signed in to raea's org and workspace (CI: FLY_API_TOKEN, MODAL_TOKEN_ID/SECRET)
set -euo pipefail
# the tools it drives, refused up front (12-10: the first run had no `fly` and failed parsing empty JSON)
for t in fly modal gh python3; do command -v "$t" >/dev/null || { echo "roll: $t isn't on PATH" >&2; exit 2; }; done
REPO=shinyobjectz/raea
HERE=$(cd "$(dirname "$0")/.." && pwd)
cd "$HERE"
say() { echo "roll: $*" >&2; }
# raea's Modal workspace only: CI's token is raea's; on a Mac, the raea profile (deploy/modal/guard.sh)
if [ -z "${MODAL_TOKEN_ID:-}" ]; then
  export MODAL_PROFILE=${MODAL_PROFILE:-raea}
  . deploy/modal/guard.sh && modal_guard
fi

commit=${1:-$(gh run list -R "$REPO" -w main.yml --branch main --status success --limit 1 --json headSha -q '.[0].headSha')}
[ -n "$commit" ] || { say "no main build yet (.github/workflows/main.yml)"; exit 2; }
short=${commit:0:10}

# the boxes, each with its Machine's state and image (raea-box-image only holds images)
boxes=$(fly apps list --org raea --json | python3 -c 'import json, sys
print(*(a["Name"] for a in json.load(sys.stdin) if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image"))')
list=""
for app in $boxes; do
  list+=$(fly machines list -a "$app" --json | python3 -c 'import json, sys
for m in json.load(sys.stdin):
    print(sys.argv[1], m["id"], m.get("state", "?"), (m.get("image_ref") or {}).get("tag", "?"))' "$app")$'\n'
done
behind=$(echo "$list" | awk -v c="$short" 'NF && $4 !~ ("-" c "$")')
[ -n "$behind" ] || { say "every box is on $short already (the farm moves with them)"; exit 0; }
# Each box that would move is asked (fly/busy.sh) now, again once the image is built (either time one is working:
# nothing moves) and as its own turn comes: the first answer alone was 16 minutes old at the last box's restart (B067).
. deploy/fly/busy.sh
# ask BOXES [ASKS]: $busy, the ones working and why, and $silent, the ones that did not answer in ASKS asks (4), half a
# minute apart: a Machine a request has just started answers on a later one (12-13: box 19, and nothing moved, B072)
ask() {
  local app why n
  busy="" silent=""
  while read -r app _; do
    for n in $(seq 1 "${2:-${ROLL_ASKS:-4}}"); do
      [ "$n" = 1 ] || sleep "${ROLL_ASK_WAIT:-30}"
      # a probe that fails says so through box_verdict's $box_silent, never by ending this script under set -e
      why=$(box_busy "$app") || true
      [ "$why" = "$box_silent" ] || break
    done
    if [ "$why" = "$box_silent" ]; then silent+="$app "; elif [ -n "$why" ]; then busy+="$app ($why) "; fi
  done <<< "$1"
}
# A box that does not answer holds nobody: the farm and the others move, it is asked again at its turn, and one silent
# to the end is left and ends the run as a finding in tools/check's shape, exit 4 (roll.yml fails on it, and drift.yml's
# issue names a box left behind). unreached BOXES WHAT-MOVED
unreached() {
  python3 -c 'import sys; sys.path.insert(0, "../../tools"); from check import finding
f = finding("roll", "error", "no answer over fly ssh from %s(%s): left on its image, where the farm refuses its renders, "
            "until a run reaches it (fly machine restart, once nothing runs on it)" % tuple(sys.argv[1:]))
print(f["severity"].upper().ljust(5), f["id"], "- ", f["what"])' "$1" "$2" >&2
  exit 4
}
# before WHEN: nothing moves while a box works, or when no box that would move answers
before() {
  ask "$behind"
  [ -z "$busy" ] || { say "not moving anything: working $1: $busy"; exit 3; }
  [ "$(wc -w <<< "$silent")" -lt "$(wc -l <<< "$behind")" ] || unreached "$silent" "no other box is behind, so nothing moved"
}
before now
[ -z "${ROLL_DRY:-}" ] || { say "would move the farm and these boxes onto $short (no answer yet from: ${silent:-none}):"; echo "$behind" >&2; exit 0; }
run=$(gh run list -R "$REPO" -w main.yml --commit "$commit" --status success --limit 1 --json databaseId -q '.[0].databaseId')
[ -n "$run" ] || { say "no main build of $commit"; exit 2; }
# the commit's build and the box image (minutes, nothing moved yet), then the farm, then the boxes: a failure stops there
build=$(mktemp -d)
gh run download -R "$REPO" "$run" -n raea-linux -D "$build"
tgz=$(ls "$build"/raea-*-linux-x86_64.tar.gz)
say "box image of $short"
image=$(RAEA_CLOUD_REF=$commit RAEA_BUILD=$tgz bash deploy/fly/box.sh image)
before "since the image's build began"
say "farm onto $short"
# 3D drawn on the GPUs (farm_plan.THREE_D_ON_GPU): every main build has the NVIDIA depth fix (engine/gpu/device's
# features_for, #387), so the switch is on; left unset, the roll put every 3D job back on software rendering
RAEA_BUILD=$tgz RAEA_COMMIT=$commit RAEA_FARM_3D_GPU=1 modal deploy deploy/modal/farm.py
# a box that began working since, or answers nothing, is passed over and asked again each minute, ROLL_TRIES times (10)
# in all. One still working then keeps its image, and the farm refuses its renders (server/offload.ts otherRaea) until
# a later run moves it: the farm holds one build, and a render refused by name costs a run less than its socket cut.
left=$behind
for try in $(seq 1 "${ROLL_TRIES:-10}"); do
  [ "$try" = 1 ] || { say "asked again in a minute: working: ${working:-none}; no answer: ${quiet:-none}"; sleep 60; }
  wait="" working="" quiet=""
  while read -r app id _ _; do
    [ -n "$app" ] || continue
    ask "$app" 1
    if [ -n "$busy$silent" ]; then wait+="$app $id"$'\n' working+=$busy quiet+=$silent; continue; fi
    say "$app onto $image (stopped; Fly starts it at its next request)"
    fly machine update "$id" -a "$app" --image "$image" --skip-start --yes > /dev/null < /dev/null
  done <<< "$left"
  left=$wait
  [ -n "$left" ] || break
done
[ -z "$working" ] || say "the farm is on $short; still working, and left on their image: $working"
[ -z "$quiet" ] || unreached "$quiet" "the farm and the others are on $short"
[ -z "$working" ] || exit 3
say "the farm and every box are on $short"
