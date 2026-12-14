#!/bin/bash
# Move raea cloud onto one commit of main (docs/system/map.md, "Services and what builds them"). The farm is deployed
# per build, as the Modal app raea-farm-SHORT (the commit's first 10), and a box reaches the farm of its own build
# (server/farm-door.ts farmOf), so a box and its farm always run one raea and nothing waits for the fleet: the build's
# farm goes up first, then each box that is idle at its turn moves (fly/busy.sh says what that is), and one that is
# working stays on its build, rendering on its build's farm, until a later run finds it idle. A farm no box runs is
# stopped, but the newest FARMS_KEPT (2). Each box's home is on its volume, so a box stopped for its new image loses
# nothing. New boxes copy a healthy box's image (raea-platform's fleet.ts), and so reach a farm that is kept.
#
#   ROLL_DRY=1 deploy/roll.sh   what it would deploy, move and stop, doing none of it
#   deploy/roll.sh [COMMIT]     COMMIT (default: main's newest commit with a main build): its farm, then every box that
#                               is idle; exits 0 having moved every box, 3 when one was working and stays on its build
#                               (the next run moves it), 4 when one did not answer (it says which; the rest moved). From
#                               sdk/cloud, with fly and modal signed in to raea's org and workspace (CI: FLY_API_TOKEN,
#                               MODAL_TOKEN_ID/SECRET)
set -euo pipefail
# the tools it drives, refused up front (12-10: the first run had no `fly` and failed parsing empty JSON)
for t in fly modal gh python3; do command -v "$t" >/dev/null || { echo "roll: $t isn't on PATH" >&2; exit 2; }; done
REPO=shinyobjectz/raea
HERE=$(cd "$(dirname "$0")/.." && pwd)
cd "$HERE"
say() { echo "roll: $*" >&2; }
parallel=${ROLL_PAR:-8}
[[ $parallel =~ ^[1-9][0-9]*$ ]] || { say "ROLL_PAR must be a positive integer"; exit 2; }
# raea's Modal workspace only: CI's token is raea's; on a Mac, the raea profile (deploy/modal/guard.sh)
if [ -z "${MODAL_TOKEN_ID:-}" ]; then
  export MODAL_PROFILE=${MODAL_PROFILE:-raea}
  . deploy/modal/guard.sh && modal_guard
fi

commit=${1:-$(gh run list -R "$REPO" -w main.yml --branch main --status success --limit 1 --json headSha -q '.[0].headSha')}
[ -n "$commit" ] || { say "no main build yet (.github/workflows/main.yml)"; exit 2; }
short=${commit:0:10}
farm=raea-farm-$short

# the boxes, each with its Machine's state and image (raea-box-image only holds images)
boxes() {
  local app
  for app in $(fly apps list --org raea --json | python3 -c 'import json, sys
print(*(a["Name"] for a in json.load(sys.stdin) if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image"))'); do
    fly machines list -a "$app" --json | python3 -c 'import json, sys
for m in json.load(sys.stdin):
    print(sys.argv[1], m["id"], m.get("state", "?"), (m.get("image_ref") or {}).get("tag", "?"))' "$app"
  done
}
list=$(boxes)
behind=$(echo "$list" | awk -v c="$short" 'NF && $4 !~ ("-" c "$")')
# the farms deployed, oldest first: raea-farm-SHORT, and raea-farm, which images from before per-build farms name
up=$(modal app list --json | python3 -c 'import json, re, sys, datetime
fs = [a for a in json.load(sys.stdin) if a.get("state") == "deployed" and re.fullmatch(r"raea-farm(-[0-9a-f]{10})?", a["description"])]
print(*(a["description"] for a in sorted(fs, key=lambda a: datetime.datetime.fromisoformat(a["created_at"]))), sep="\n")')
grep -qx "$farm" <<< "$up" && deployed=1 || deployed=""
. deploy/fly/busy.sh
# a Fly call ended after ROLL_CALL_S (300) seconds: 12-14, an update of box 7 waited 36 minutes, and roll.yml's hour ran
# out with three boxes behind and no farm stopped
bounded() {
  "$@" &
  local p=$! w rc
  (sleep "${ROLL_CALL_S:-300}" && kill "$p") > /dev/null 2>&1 &
  w=$!
  wait "$p" && rc=0 || rc=$?
  kill "$w" 2> /dev/null || true
  return "$rc"
}
# ask BOXES [ASKS]: $busy, the ones working and why, and $silent, the ones that did not answer in ASKS asks (4), half a
# minute apart: a Machine a request has just started answers on a later one (12-13: box 19, and nothing moved, B072)
ask() {
  local app why n
  busy="" silent=""
  while read -r app _; do
    [ -n "$app" ] || continue
    for n in $(seq 1 "${2:-${ROLL_ASKS:-4}}"); do
      [ "$n" = 1 ] || sleep "${ROLL_ASK_WAIT:-30}"
      # a probe that fails says so through box_verdict's $box_silent, never by ending this script under set -e; one
      # ended for its time said nothing, and counts as no answer, never as idle
      why=$(bounded box_busy "$app") || [ -n "$why" ] || why=$box_silent
      [ "$why" = "$box_silent" ] || break
    done
    if [ "$why" = "$box_silent" ]; then silent+="$app "; elif [ -n "$why" ]; then busy+="$app ($why) "; fi
  done <<< "$1"
}
# A box that does not answer holds nobody: it is left on its build, asked again at the next run, and ends this one as a
# finding in tools/check's shape, exit 4 (roll.yml fails on it). unreached BOXES WHAT-MOVED
unreached() {
  python3 -c 'import sys; sys.path.insert(0, "../../tools"); from check import finding
f = finding("roll", "error", "no answer over fly ssh from %s(%s): left on its build, until a run reaches it (fly machine "
            "restart, once nothing runs on it)" % tuple(sys.argv[1:]))
print(f["severity"].upper().ljust(5), f["id"], "- ", f["what"])' "$1" "$2" >&2
  exit 4
}
# the farms no box runs, but the newest FARMS_KEPT, given the box list on stdin: raea-farm (from before per-build
# farms) while a box runs a build that has no farm of its own
unused() {
  python3 -c 'import sys
up, kept = sys.argv[1].split(), int(sys.argv[2])
builds = {"raea-farm-" + l.split()[3].rsplit("-", 1)[-1] for l in sys.stdin if len(l.split()) == 4}
mine = [f for f in dict.fromkeys(up) if f != "raea-farm"]
keep = builds | set(mine[max(0, len(mine) - kept):]) | ({"raea-farm"} if builds - set(mine) else set())
print(*(f for f in dict.fromkeys(up) if f not in keep))' "$1" "${FARMS_KEPT:-2}"
}

if [ -n "${ROLL_DRY:-}" ]; then
  ask "$behind"
  say "farm $farm: $([ -n "$deployed" ] && echo up || echo 'would deploy'); boxes behind, each moved if idle at its turn (working now: ${busy:-none}; no answer: ${silent:-none}):"$'\n'"$behind"
  say "farms no box runs as the boxes are now, which it would stop: $(unused "$up"$'\n'"$farm" <<< "$list")"
  exit 0
fi

# the commit's main build: the farm's raea and the box image's
tgz=""
build() {
  [ -z "$tgz" ] || return 0
  local run dir
  run=$(gh run list -R "$REPO" -w main.yml --commit "$commit" --status success --limit 1 --json databaseId -q '.[0].databaseId')
  [ -n "$run" ] || { say "no main build of $commit"; exit 2; }
  dir=$(mktemp -d)
  gh run download -R "$REPO" "$run" -n raea-linux -D "$dir"
  tgz=$(ls "$dir"/raea-*-linux-x86_64.tar.gz)
}
# The farm first: a box moved onto the build reaches it at its next start. Its address is the one a box makes of its own
# build's (farm-door.ts farmOf), and it answers before any box moves
if [ -z "$deployed" ]; then
  build
  say "farm $farm"
  # 3D drawn on the GPUs (farm_plan.THREE_D_ON_GPU): every main build has the NVIDIA depth fix (engine/gpu/device's
  # features_for, #387), so the switch is on; left unset, the roll put every 3D job back on software rendering
  out=$(RAEA_FARM_APP=$farm RAEA_BUILD=$tgz RAEA_COMMIT=$commit RAEA_FARM_3D_GPU=1 modal deploy deploy/modal/farm.py 2>&1) || { echo "$out" | tail -30 >&2; exit 1; }
  url=$(grep -oE "https://[a-z0-9-]+--$farm-api(\.[a-z0-9-]+)*\.modal\.run" <<< "$out" | head -1)
  [ -n "$url" ] || { echo "$out" | tail -30 >&2; say "$farm deployed at no address a box makes of its build (https://WORKSPACE--$farm-api...modal.run): no box moves"; exit 1; }
  curl -fsS -m 300 --retry 3 --retry-all-errors "$url/healthz" > /dev/null || { say "$farm doesn't answer at $url: no box moves"; exit 1; }
  say "$farm answers at $url"
  up+=$'\n'"$farm"
fi

# the box image: one a box already runs on this build, else built from it (minutes) once a box is idle to take it
image=""
was=$(echo "$list" | awk -v c="$short" 'NF && $4 ~ ("-" c "$") {print $4; exit}')
[ -z "$was" ] || image=registry.fly.io/raea-box-image:$was
# Each idle box is checked immediately before its update. Busy or silent boxes wait for the next attempt.
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkfifo "$t/turns"
exec 3<> "$t/turns"
# One token per worker, at most one per machine in the list.
awk -v n="$parallel" 'NF && ++i <= n { print "" }' <<< "$behind" >&3
# One result per attempt and machine. A dash marks success. Otherwise keep the retry, busy and silent fields.
turn() {
  ask "$1" 1
  if [ -z "$busy$silent" ]; then
    say "$1 onto $image (stopped; Fly starts it at its next request)"
    if bounded fly machine update "$2" -a "$1" --image "$image" --skip-start --yes > /dev/null; then echo - > "$t/$try-$2"; return; fi
    say "$1: Fly's update didn't end within ${ROLL_CALL_S:-300} s"
    silent="$1 "
  fi
  printf '%s %s\037%s\037%s\n' "$1" "$2" "$busy" "$silent" > "$t/$try-$2"
}
left=$behind working="" quiet=""
for try in $(seq 1 "${ROLL_TRIES:-3}"); do
  [ -n "$left" ] || break
  [ "$try" = 1 ] || { say "asked again in a minute: working: ${working:-none}; no answer: ${quiet:-none}"; sleep 60; }
  wait="" working="" quiet=""
  # Build once when an idle box needs the image. Every worker probes again after the build.
  while [ -z "$image" ] && read -r app _; do
    [ -n "$app" ] || continue
    ask "$app" 1
    if [ -n "$busy$silent" ]; then working+=$busy quiet+=$silent; continue; fi
    build && say "box image of $short"
    image=$(RAEA_CLOUD_REF=$commit RAEA_BUILD=$tgz bash deploy/fly/box.sh image)
    working="" quiet=""
  done <<< "$left"
  [ -n "$image" ] || continue
  while read -r app id _ _; do
    [ -n "$app" ] || continue
    read -r -u 3 _
    (trap 'echo >&3' EXIT; turn "$app" "$id") < /dev/null &
  done <<< "$left"
  wait
  # A worker that exited without writing a result counts as no answer.
  while read -r app id _ _; do
    [ -n "$app" ] || continue
    r=$(cat "$t/$try-$id" 2> /dev/null || printf '%s %s\037\037%s ' "$app" "$id" "$app")
    [ "$r" != - ] || continue
    IFS=$'\037' read -r a b s <<< "$r"
    wait+="$a"$'\n' working+=$b quiet+=$s
  done <<< "$left"
  left=$wait
done

# the farms no box runs now, but the newest FARMS_KEPT, stopped (a box is never moved back, so none returns to one)
for f in $(boxes | unused "$up"); do
  say "farm $f: no box runs its build, stopped"
  modal app stop -y "$f" > /dev/null
done
[ -z "$working" ] || say "the farm $farm is up; still working, and left on their build and its farm: $working"
[ -z "$quiet" ] || unreached "$quiet" "the farm and the others are on $short"
[ -z "$working" ] || exit 3
say "the farm and every box are on $short"
