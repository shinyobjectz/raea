#!/bin/bash
# The joins bench: real talking takes cut five ways by raea cut's edges and the ones tried against them, every clip
# heard again by parakeet-mlx, every edge graded (bench.ts says the arms, judge.ts the grades). It decided what
# `raea cut` measures (src/joins.ts) against docs/keep-or-replace.md's rubric; rerun it when either changes.
#
#   engine/cli/bench/joins/run.sh DATA [OUT]
#
# DATA holds each take as TAKE.wav (16 kHz mono 16-bit: `raea media audio TAKE --rate 16000 --mono -o TAKE.wav`) beside
# its TAKE.words.json (raea cut's transcript). Takes are a person's footage: DATA and OUT stay outside the repository,
# and so do the numbers per take (the rubric doc keeps only totals). OUT defaults to DATA/out.
# Needs bun and parakeet-mlx (tools/ensure.sh parakeet-mlx). Hearing runs a few files at a time and picks up where it
# stopped, so a run the memory guard ends can be started again.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../.." && pwd)
data=$(cd "${1:?run.sh DATA [OUT]}" && pwd)
out=${2:-$data/out}
mkdir -p "$out/heard"
out=$(cd "$out" && pwd)
case "$out/" in "$root"/*) echo "run.sh: OUT ($out) is inside the repository; keep a person's takes and numbers out of it" >&2; exit 2 ;; esac

takes=()
for w in "$data"/*.words.json; do
  t=$(basename "$w" .words.json)
  [ -f "$data/$t.wav" ] && takes+=("$t")
done
[ ${#takes[@]} -gt 0 ] || { echo "run.sh: no TAKE.wav beside a TAKE.words.json in $data" >&2; exit 2; }

bun "$here/bench.ts" "$data" "$out" "${takes[@]}"

parakeet=$(command -v parakeet-mlx || bash "$root/tools/ensure.sh" parakeet-mlx)
while :; do
  todo=()
  for f in "$out"/*.wav; do
    k=$(basename "$f" .wav)
    [ -f "$out/heard/$k.json" ] || todo+=("$f")
  done
  [ ${#todo[@]} -eq 0 ] && break
  "$parakeet" "${todo[@]:0:8}" --output-format json --output-dir "$out/heard" > /dev/null
done

bun "$here/judge.ts" "$out"
