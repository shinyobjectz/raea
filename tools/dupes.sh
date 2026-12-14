#!/bin/bash
# Copied code, as a ratchet: jscpd's token clones in raea's hand-written Rust (tests too), TypeScript, JavaScript and
# Python. Exits 1 when it finds more clones, or more duplicated lines, than tools/dupes.max allows; when it finds fewer
# it says so: lower the numbers in the same commit, so they only go down. The files are the census's (tools/system.py
# files: what .gitattributes marks generated or vendored, vendor/ and node_modules/ are left out), less fixtures/. A
# clone counts from 20 lines, the DRY stop line: a shorter one saves too little once a shared signature is added. A
# deliberate copy is fenced in its file (jscpd:ignore-start, -end, with why) and listed in tools/dupes.max (fenced=).
#   tools/dupes.sh            the check (tools/check)
#   tools/dupes.sh report     every clone, to find what to fold together
# jscpd at the version CI installs (.github/workflows/ci.yml's pinned tools), else that version through bunx; under
# antsy, held to 4 GB, where antsy is (a scan of the tree peaks near 1.3 GB).
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 2
pin=$(grep -o 'jscpd@[0-9.]*' .github/workflows/ci.yml | head -1)
if [ "$(jscpd --version 2>/dev/null)" = "jscpd ${pin#jscpd@}" ]; then jscpd=(jscpd)
elif command -v bunx >/dev/null && [ -n "$pin" ]; then jscpd=(bunx "$pin")
else echo "dupes: needs jscpd at CI's pin, ${pin:-none found} (cargo install --locked $pin)"; exit 1; fi
command -v antsy >/dev/null && jscpd=(antsy run --name dupes --mem 4G --stall 5m -- "${jscpd[@]}")
jscpd+=(--min-lines 20 --no-gitignore --no-tips)
files=$(python3 tools/system.py files | grep -E '\.(rs|ts|tsx|js|jsx|mjs|py)$' | grep -Ev '(^|/)fixtures?/') || exit 1
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
[ "${1:-}" = report ] && { "${jscpd[@]}" --reporters console --no-colors --absolute $files | sed "s#$ROOT/##g"; exit; }
"${jscpd[@]}" --reporters json --output "$out" --silent $files >"$out/log" 2>&1 || { cat "$out/log"; echo "dupes: jscpd failed"; exit 1; }
read -r clones lines < <(python3 -c 'import json,sys; t=json.load(open(sys.argv[1]))["statistics"]["total"]; print(t["clones"], t["duplicatedLines"])' "$out/jscpd-report.json")
read -r max_clones max_lines < <(awk -F= '/^clones=/{c=$2} /^lines=/{l=$2} END{print c, l}' tools/dupes.max)
[ -n "$clones" ] && [ -n "$max_clones" ] && [ -n "$max_lines" ] || { echo "dupes: no count from jscpd, or no clones= and lines= in tools/dupes.max"; exit 1; }
# a copy fenced off from jscpd (jscpd:ignore-start) counts only where tools/dupes.max lists it as deliberate
unlisted=$(grep -l 'jscpd:ignore-start' $files | grep -vxF -f <(sed -n 's/^fenced=//p' tools/dupes.max))
[ -z "$unlisted" ] || { echo "dupes: fenced off from jscpd but not listed in tools/dupes.max as a deliberate copy: $unlisted"; exit 1; }
[ "$clones" -gt "$max_clones" ] || [ "$lines" -gt "$max_lines" ] && { echo "dupes: $clones clones of $lines lines (allowed $max_clones and $max_lines): fold the new copy into what it copies (tools/dupes.sh report lists every clone)"; exit 1; }
if [ "$clones $lines" != "$max_clones $max_lines" ]; then echo "dupes: ok, and down to $clones clones of $lines lines: set tools/dupes.max to clones=$clones lines=$lines"
else echo "dupes: ok ($clones clones of $lines lines)"; fi
