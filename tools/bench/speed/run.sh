#!/bin/bash
# How fast raea renders the L2 compositions (tools/bench/p26-baseline/manifest.jsonl, resolved as P26 resolves them; the
# plugin build's rows left out). Each is rendered whole to an MP4, once to warm up and then RUNS times, the export
# cache off. Two speeds, each the video's seconds over wall seconds (2.0x: two seconds of video for each second waited):
#   frames  over the time spent making and encoding the frames (the render's own count: RAEA_RENDER_STATS'
#           fps_incl_encode)
#   render  over the whole command, spawn to exit: what a person waits for. The frames plus the rest of the command
#           (the bundle, the page's start, sound, the end checks, signing), which the "rest" column holds
# One line a composition: each speed's median and the range of its runs, the rest's median, and the load. SLOW marks a
# median frame speed under 1.0x. Then the slowest medians, and how many compositions render slower than they play.
# Each run prints its own line as it ends (a game's 36000-frame bound renders for minutes).
#
#   tools/bench/speed/run.sh [RAEA_BIN]     (default target/release/raea; RUNS=5; ONLY=a grep -E pattern limits the
#                                      compositions)
#
# A measurement, not a check: it exits 1 only when a composition makes no video. Run it under antsy with a memory cap
# (a whole render of the 1-frame sdk/react/bench/css/svg.tsx grows without bound after writing its frame). A loaded
# machine is slower: read the range before the median, and the load printed with each line.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE=$ROOT/tools/bench/p26-baseline
# shellcheck source=tools/bench/p26-baseline/lib.sh
. "$HERE/lib.sh"
BIN=${1:-${RAEA_BIN:-$ROOT/target/release/raea}}
RUNS=${RUNS:-5}
[ -x "$BIN" ] || { echo "speed: no raea at $BIN" >&2; exit 2; }
WORK=$(mktemp -d "${TMPDIR:-/tmp}/raea-speed.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
now() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
load() { sysctl -n vm.loadavg 2>/dev/null | awk '{ print $2 }' || cut -d' ' -f1 /proc/loadavg; }
range() { printf '%s\n' "$@" | sort -n | awk '{ v[NR] = $1 } END { print v[1], v[int((NR + 1) / 2)], v[NR] }'; }
fail=0 n=0 slow=0 under=0 worst='' wrel='' rworst='' rrel=''
for rel in $(jq -r 'select(.binary | test("bevy-plugins|bin-avian") | not) | .composition' "$HERE/manifest.jsonl" | awk '!seen[$0]++'); do
  [ -n "${ONLY:-}" ] && ! grep -qE "$ONLY" <<< "$rel" && continue
  p26_src "$rel"
  speeds=() whole=() rest=() secs=
  for i in $(seq 0 "$RUNS"); do
    rm -f "$WORK/out.mp4"
    t0=$(now)
    # its exit isn't read: the end checks (raea check --at render) fail a composition on what it shows, after the MP4
    # is written, and that's no slower render
    (cd "$dir" && RAEA_EXPORT_CACHE=0 RAEA_RENDER_STATS=1 RAEA_DESPITE="all: speed times the render, not what its scene says" \
      "$BIN" render "$src" ${copt[@]+"${copt[@]}"} -o "$WORK/out.mp4") > "$WORK/log" 2>&1
    t1=$(now)
    secs=$(ffprobe -v error -select_streams v:0 -show_entries stream=duration -of csv=p=0 "$WORK/out.mp4" 2>/dev/null)
    [ -n "$secs" ] || { echo "FAIL $rel: no video came out: $(grep -m1 -E 'REFUSED|error|Error|panicked' "$WORK/log" | cut -c1-200)"; fail=1; continue 2; }
    fps=$(grep '^{' "$WORK/log" | grep fps_incl_encode | tail -1 | jq -r '"\(.frames) \(.fps_incl_encode)"')
    [ -n "$fps" ] || { echo "FAIL $rel: the render said no frame count (RAEA_RENDER_STATS)"; fail=1; continue 2; }
    # run 0 warms the caches (the bundle, shaders, fonts); it isn't counted
    [ "$i" = 0 ] && continue
    read -r f w r <<< "$(awk -v s="$secs" -v a="$t0" -v b="$t1" -v fps="$fps" 'BEGIN { split(fps, x, " "); t = x[1] / x[2]
      printf "%.2f %.2f %.2f", s / t, s / (b - a), (b - a) - t }')"
    speeds+=("$f"); whole+=("$w"); rest+=("$r")
    echo "  run $i of $RUNS: frames ${f}x, render ${w}x, rest $r s  $rel"
  done
  read -r lo med hi <<< "$(range "${speeds[@]}")"
  read -r rlo rmed rhi <<< "$(range "${whole[@]}")"
  read -r _ xmed _ <<< "$(range "${rest[@]}")"
  n=$((n + 1)) ok=ok
  awk -v m="$med" 'BEGIN { exit !(m < 1) }' && { slow=$((slow + 1)); ok=SLOW; }
  awk -v m="$rmed" 'BEGIN { exit !(m < 1) }' && under=$((under + 1))
  if [ -z "$worst" ] || awk -v m="$med" -v w="$worst" 'BEGIN { exit !(m < w) }'; then worst=$med wrel=$rel; fi
  if [ -z "$rworst" ] || awk -v m="$rmed" -v w="$rworst" 'BEGIN { exit !(m < w) }'; then rworst=$rmed rrel=$rel; fi
  printf '%-4s frames %6sx (%s-%s)  render %5sx (%s-%s)  rest %5s s  %d runs  %6.2f s of video  load %s  %s\n' \
    "$ok" "$med" "$lo" "$hi" "$rmed" "$rlo" "$rhi" "$xmed" "${#speeds[@]}" "$secs" "$(load)" "$rel"
done
echo "speed: $n compositions; frames slower than they play in $slow (slowest ${worst:-none}x, $wrel); the whole render slower than they play in $under (slowest ${rworst:-none}x, $rrel)"
exit $fail
