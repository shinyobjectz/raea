#!/bin/bash
# Move raea cloud onto one commit of main, all at once: the farm and every box (docs/system/map.md, "Services and what
# builds them"). A box hands its renders only to a farm on its own raea (server/offload.ts otherRaea), and a main
# build's version names its commit, so the two move together or renders stop. Only while every box is idle: stopped,
# or started with nothing going on (its /v1/health `busy`, server/idle.ts), a project's hold aside: an unfinished
# project's awake alarm touches the hold every few minutes with nothing running, and one such box held every box and
# the farm off main for a day, so a box with a hold (or only a recent request) and nothing running, no process in its
# work folder and no connection open moves. Each box's home is on its
# volume, so a box stopped for its new image loses nothing. New boxes copy a healthy box's image (raea-platform's
# fleet.ts), so they follow.
#
#   ROLL_DRY=1 deploy/roll.sh   what it would move, moving nothing
#   deploy/roll.sh [COMMIT]     COMMIT (default: main's newest commit with a main build) onto the farm and every box;
#                               exits 0 having moved everything, or with nothing to move, and 3 when a box is busy (it
#                               says which; run it again once they've stopped). From sdk/cloud, with fly and modal
#                               signed in to raea's org and workspace (CI: FLY_API_TOKEN, MODAL_TOKEN_ID/SECRET)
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

commit=${1:-}
if [ -z "$commit" ]; then
  commit=$(gh run list -R "$REPO" -w main.yml --branch main --status success --limit 1 --json headSha -q '.[0].headSha')
fi
[ -n "$commit" ] || { say "no main build yet (.github/workflows/main.yml)"; exit 2; }
short=${commit:0:10}

# the boxes, each with its Machine's state and image (raea-box-image only holds images)
boxes=$(fly apps list --org raea --json | python3 -c '
import json, sys
for a in json.load(sys.stdin):
    if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image":
        print(a["Name"])')
list=""
for app in $boxes; do
  list+=$(fly machines list -a "$app" --json | APP=$app python3 -c '
import json, os, sys
for m in json.load(sys.stdin):
    print(os.environ["APP"], m["id"], m.get("state", "?"), (m.get("image_ref") or {}).get("tag", "?"))')$'\n'
done
behind=$(echo "$list" | awk -v c="$short" 'NF && $4 !~ ("-" c "$")')
[ -n "$behind" ] || { say "every box is on $short already (the farm moves with them)"; exit 0; }
# a started box is asked, over fly ssh, why it isn't idle: its /v1/health `busy` (null: idle). An image from before
# `busy` (12-10) is judged as idle.ts judges, the hold aside: no agent or job, no process in the work folder
probe=$(base64 <<'SH' | tr -d '\n'
curl -fsS -m 10 -H "authorization: Bearer $RAEA_CLOUD_TOKEN" "http://localhost:${PORT:-8080}/v1/health" || echo '{}'
echo
# (grep -c exits 1 on a count of 0, and the probe's exit is fly ssh's)
for p in /proc/[0-9]*; do readlink "$p/cwd"; done 2> /dev/null | grep -cE '^/home/(raea|sprite)/work(/|$)' || true
# connections open to the server (an upload, an agent's socket, a shell's stream): /proc/net/tcp*, local port, state 01
cat /proc/net/tcp /proc/net/tcp6 2> /dev/null | awk -v p=":$(printf %04X "${PORT:-8080}")" '$2 ~ p"$" && $4 == "01"' | wc -l
SH
)
why_busy() {
  fly ssh console -a "$1" -C "sh -c 'echo $probe | base64 -d | sh'" 2> /dev/null | python3 -c '
import json, sys
lines = sys.stdin.read().strip().splitlines()
try:
    h = json.loads(lines[0])
    procs = int(lines[1])
    conns = int(lines[2]) if len(lines) > 2 else 0
except Exception:
    print("its health did not answer"); sys.exit()
if "busy" in h:
    # idle.ts names its first reason only. The awake alarm of an unfinished project touches the hold by a request, so such a
    # box says "a request came lately" for as long as the project waits (12-11: raea-box-11 held the roll 3 hours with
    # no agent, job, process or connection). Either reason with nothing running, working or connected moves.
    quiet = h["busy"] in ("a project holds it", "a request came lately") and not (procs or conns or h.get("running") or h.get("jobs") or h.get("agent"))
    print("" if quiet else h["busy"] or ""); sys.exit()
why = [w for w, on in (("agents running", h.get("running")), ("jobs held", h.get("jobs")),
                       (f"{procs} processes in its work folder", procs)) if on]
print("; ".join(why))'
}
busy=""
while read -r app _ state _; do
  [ -n "$app" ] || continue
  case $state in stopped | suspended) continue ;; esac
  # a probe that fails says so through why_busy's "did not answer", never by ending this script under set -e
  why=$(why_busy "$app") || true
  [ -z "$why" ] || busy+="$app ($why) "
done <<< "$behind"
if [ -n "$busy" ]; then
  say "not moving anything: busy now: $busy"
  exit 3
fi

if [ -n "${ROLL_DRY:-}" ]; then
  say "would move the farm and these boxes onto $short:"; echo "$behind" >&2
  exit 0
fi
run=$(gh run list -R "$REPO" -w main.yml --commit "$commit" --status success --limit 1 --json databaseId -q '.[0].databaseId')
[ -n "$run" ] || { say "no main build of $commit"; exit 2; }
# the commit's build, then the farm, then the boxes: a failure stops before anything after it moves
build=$(mktemp -d)
gh run download -R "$REPO" "$run" -n raea-linux -D "$build"
tgz=$(ls "$build"/raea-*-linux-x86_64.tar.gz)
say "farm onto $short"
# 3D drawn on the GPUs (farm_plan.THREE_D_ON_GPU): every main build has the NVIDIA depth fix (engine/gpu/device's
# features_for, #387), so the switch is on; left unset, the roll put every 3D job back on software rendering
RAEA_BUILD=$tgz RAEA_COMMIT=$commit RAEA_FARM_3D_GPU=1 modal deploy deploy/modal/farm.py
say "box image of $short"
image=$(RAEA_CLOUD_REF=$commit RAEA_BUILD=$tgz bash deploy/fly/box.sh image)
echo "$behind" | while read -r app id _ _; do
  [ -n "$app" ] || continue
  say "$app onto $image (stopped; Fly starts it at its next request)"
  fly machine update "$id" -a "$app" --image "$image" --skip-start --yes > /dev/null
done
say "the farm and every box are on $short"
