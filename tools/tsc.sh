#!/bin/bash
# S8a's tsc: the SDK's library sources (sdk/*/src, integrations/*/sdk/src) and the committed
# compositions (content/, examples/) typed by the SDK umbrella's TypeScript, with bun's own types
# (sdk/raea/tsconfig.check.json; the packages' tsconfig.json is unchanged), and sdk/r3f and apps/cli's verbs (its
# tsconfig.check.json) with sdk/r3f's own TypeScript, each under a bounded heap. A ratchet, run by tools/check: tools/tsc.known
# lists the errors left, each as file, code and message (no line or column, so an edit above one doesn't move it).
# Exits 1 on an error not in the list; one fixed is printed so the list can shrink.
#
#   tools/tsc.sh            check
#   tools/tsc.sh --accept   rewrite tools/tsc.known to this run's errors; refused when that is more errors than it lists
set -uo pipefail
# one collation for sort and comm, here and in known.txt: under a locale's, comm can misread a sorted list, and a known
# error reads as both fixed and new
export LC_ALL=C
cd "$(dirname "$0")/.."
CHECK=sdk/raea/tsconfig.check.json
TSC=$(dirname "$CHECK")/node_modules/.bin/tsc; KNOWN=tools/tsc.known
[ -x "$TSC" ] || { echo "FAIL tsc: $TSC missing (bun install in $(dirname "$CHECK"))"; exit 1; }
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
"$TSC" -p "$CHECK" > "$out/raw" 2>&1
# sdk/r3f with its own TypeScript 6 (sdk/r3f/package.json): 7 never finishes @types/three's TSL types (B143). The heap
# cap fails a regression here instead of swapping the machine; its own errors only (the rest are the check above's).
R3F=sdk/r3f/node_modules/typescript/lib/tsc.js
[ -f "$R3F" ] || { echo "FAIL tsc: $R3F missing (bun install in sdk/r3f)"; exit 1; }
node --max-old-space-size=2048 "$R3F" -p sdk/r3f/tsconfig.json --pretty false > "$out/r3f" 2>&1
[ $? -le 2 ] || { echo "FAIL tsc: sdk/r3f's tsc went over its 2 GB heap, or crashed (B143)"; tail -5 "$out/r3f"; exit 1; }
# apps/cli's verbs (show, clothes, library...), which raea runs on its V8 and nothing else types: about 400 MB of 1 GB
node --max-old-space-size=1024 "$R3F" -p apps/cli/tsconfig.check.json --pretty false > "$out/cli" 2>&1; [ $? -le 2 ] || { echo "FAIL tsc: apps/cli's tsc went over its 1 GB heap, or crashed"; tail -5 "$out/cli"; exit 1; }
grep '^sdk/r3f/' "$out/r3f" >> "$out/raw"; grep '^apps/cli/' "$out/cli" >> "$out/raw"
# "path(line,col): error TSn: message" -> "path: TSn: message", paths from the repo root (in a message too); a message's
# own lines kept as one
sed -nE 's|^(\.\./)*([^(]+)\([0-9]+,[0-9]+\): error (TS[0-9]+): (.*)$|\2: \3: \4|p' "$out/raw" \
  | sed -E 's|^content/|content/|; s|^([a-z]+/src/)|sdk/\1|' | sed "s|$PWD/||g" | sort > "$out/now"
if [ "${1:-}" = "--accept" ]; then
  [ "$(wc -l < "$out/now")" -le "$(wc -l < "$KNOWN")" ] || { echo "FAIL tsc: refused, more errors than $KNOWN lists"; exit 1; }
  cp "$out/now" "$KNOWN"
  echo "tsc: tools/tsc.known now $(wc -l < "$KNOWN" | tr -d ' ') errors"
  exit 0
fi
[ -f "$KNOWN" ] || { echo "FAIL tsc: no $KNOWN (run with --accept once)"; exit 1; }
comm -13 "$KNOWN" "$out/now" > "$out/new"
comm -23 "$KNOWN" "$out/now" > "$out/gone"
if [ -s "$out/gone" ]; then
  echo "tsc: $(wc -l < "$out/gone" | tr -d ' ') known errors fixed (--accept to drop them):"
  sed 's/^/  /' "$out/gone"
fi
if [ -s "$out/new" ]; then
  echo "FAIL tsc: $(wc -l < "$out/new" | tr -d ' ') new errors:"
  sed 's/^/  /' "$out/new"
  exit 1
fi
echo "PASS tsc: $(wc -l < "$out/now" | tr -d ' ') errors, all known"
