#!/bin/bash
# raea's one retired-names gate. docs/system/glossary.tsv is the concepts and the word for each, for people to read;
# docs/system/retired.tsv is what this gate refuses, each row the enforcement of one glossary decision: a name that is
# gone (a command, file or package raea's loop replaced, docs/goal.feature MK41, MK45) or a word kept for one sense
# only. A skill, a guide, the manual, help text or code that still says one teaches an agent a name that isn't there
# or a word in the wrong sense, so this fails on each, with its file and line and what to say instead. A spec or doc
# cited by a path that is nowhere sends a reader to nothing, so it fails on that too (B113).
#
#   tools/retired.sh [DIR...]   this checkout and its submodules, and each DIR given; CI runs it on this one
#   tools/retired.sh --skip FILE DIR...   each DIR alone, FILE its skip list, no row's kept paths (raea-platform's gate)
#
# Not held to it: what docs/system/retired.skip.tsv names (changelogs, dated records, the code that moves a plan.org to
# plan.ts once), and a spec's scenarios tagged @history (what it replaced, and the refusals that name it: tagged, so the
# rest of the spec is held; a whole spec retired is tagged on its Feature and on each scenario).
set -euo pipefail
skip=docs/system/retired.skip.tsv own=1; [ "${1:-}" != --skip ] || { skip=$(realpath "$2"); own=; shift 2; }
cd "$(dirname "$0")/.."

# each refused pattern and what to say instead, one per line: docs/system/retired.tsv (ERE<TAB>say instead, and when a
# row holds back somewhere, a third column: the git pathspecs, space-separated, it doesn't hold, each named in its say);
# the files not held to any row and why: docs/system/retired.skip.tsv (a git pathspec<TAB>why). Both sorted (LC_ALL=C
# sort), so two changes that each add a row land on different lines; an unsorted or doubled row fails.
for t in docs/system/retired.tsv "$skip"; do
  max=2; [ "$t" = docs/system/retired.tsv ] && max=3
  awk -F'\t' -v max=$max 'NF < 2 || NF > max || $1 == "" || $2 == "" || (NF == 3 && $3 == "") { print FILENAME ":" FNR ": not " (max == 3 ? "two or three" : "two") " tab-separated columns"; bad = 1 } END { exit bad }' "$t"
  LC_ALL=C sort -c -u "$t" || { echo "FAIL retired: $t isn't sorted (LC_ALL=C sort -u -o $t $t)"; exit 1; }
done
SKIP=(); while IFS=$'\t' read -r path _; do SKIP+=(":!$path"); done < "$skip"
# a pull request or commit of the archived skills repository, cited as where a change was made
HISTORY='raea-skills (PR )?(#[0-9]+|[a-z-]+ [0-9a-f]{7}([^0-9a-z]|$))'

fail=0
scan() {
  local dir=${1:-.} sub=${2:-} hist
  # a spec's @history scenarios, path:line a line: from the tag to the next scenario, rule or feature (its tags left to it)
  hist=$(git -C "$dir" grep -l -I $sub -e '@history' -- '*.feature' 2>/dev/null | while IFS= read -r f; do
    awk -v f="$f" '{ L[NR] = $0 } END { for (i = 1; i <= NR; i++) if (L[i] ~ /^[ \t]*@/ && L[i] ~ /(^|[ \t])@history([ \t]|$)/) {
      k = i + 1; while (k <= NR && L[k] ~ /^[ \t]*(@|#|$)/) k++
      e = k + 1; while (e <= NR && L[e] !~ /^[ \t]*(Scenario|Scenario Outline|Example|Rule|Feature):/) e++
      if (e > NR) e = NR; else { e--; while (e > k && L[e] ~ /^[ \t]*(@|$)/) e-- }
      for (j = i; j <= e; j++) print f ":" j } }' "$dir/$f"
  done || true)
  while IFS=$'\t' read -r re say keep <&3; do
    local paths=() kept=(); read -r -a paths <<<"${own:+$keep}"
    for k in ${paths[@]+"${paths[@]}"}; do kept+=(":!$k"); done
    # a Mac's git grep -E has no \b (BSD regex, so every entry with one matched nothing there): a boundary is spelled
    # as the characters around it
    [[ $re == *'\b' ]] && re="${re%\\b}([^[:alnum:]_]|\$)"
    re=${re//\\b/(^|[^[:alnum:]_])}
    while IFS= read -r hit; do
      [ -n "$hit" ] || continue
      printf 'FAIL retired: %s%s: "%s" is retired; say %s\n' "${1:+$1/}" "$(cut -d: -f1,2 <<<"$hit")" "$(grep -oE "$re" <<<"$hit" | head -1)" "$say"
      fail=1
    done < <(git -C "$dir" grep -n -I -E $sub -e "$re" -- . "${SKIP[@]}" ${kept[@]+"${kept[@]}"} 2>/dev/null | grep -vE "$HISTORY" | H=$hist awk -F: 'BEGIN { split(ENVIRON["H"], a, "\n"); for (i in a) old[a[i]] } !(($1 ":" $2) in old)' || true)
  done 3< docs/system/retired.tsv
  # a spec or doc cited by a path that is nowhere (B113): not from the root, the citing file's folder or one above it (a
  # package's spec/), nor, for a bare NAME.feature (kebab-case, as every spec is named), any spec's name. Vendored
  # code and raea-platform's paths aside
  [ -z "${1:-}" ] || return 0
  { git grep -n -I -E --untracked -e '(docs/[[:alnum:]_/.-]+\.md|\.feature)([^[:alnum:]_-]|$)' -- . "${SKIP[@]}" ':!vendor/**' \
    ':!**/vendor/**' || true; } | H=$hist awk 'BEGIN { split(ENVIRON["H"], a, "\n"); for (i in a) old[a[i]] }
    function norm(p,   n, a, o, i, k) { n = split(p, a, "/"); for (i = 1; i <= n; i++) if (a[i] == "..") k -= k > 0
      else if (a[i] != "." && a[i] != "") o[++k] = a[i]; p = o[1]; for (i = 2; i <= k; i++) p = p "/" o[i]; return p }
    function here(f, c,   d) { if (c !~ /\//) return c in base
      for (d = f; d != ""; ) { sub(/\/?[^\/]*$/, "", d); if (norm(d == "" ? c : d "/" c) in have) return 1 } }
    FNR == NR { have[$0]; n = split($0, p, "/"); base[p[n]]; next }
    { f = $0; sub(/:.*/, "", f); t = substr($0, length(f) + 2); n = t; sub(/:.*/, "", n); t = substr(t, length(n) + 2)
      while (!((f ":" n) in old) && match(t, /(\.\.?\/)*([[:alnum:]_@.+-]+\/)*(docs\/[[:alnum:]_\/.-]+\.(md|feature)|[[:alnum:]-]+\.feature)/)) {
        c = substr(t, RSTART, RLENGTH); pre = substr(t, 1, RSTART - 1); t = substr(t, RSTART + RLENGTH)
        if (pre !~ /[[:alnum:]_\/.@-]$|raea-platform[^ ]* $/ && t !~ /^[[:alnum:]_-]/ && !here(f, c)) { bad = 1
          printf "FAIL retired: %s:%s: \"%s\" is cited and is nowhere; cite the spec or doc that owns it now, or nothing\n", f, n, c } } }
    END { exit bad }' <(git ls-files -co --exclude-standard) - || fail=1
}

# this checkout with what isn't committed yet, then each submodule as a repo of its own (not with --skip)
[ -z "$own" ] || scan "" --untracked
for m in $([ -z "$own" ] || git config -f .gitmodules --get-regexp '\.path$' | awk '{print $2}'); do
  [ -e "$m/.git" ] && scan "$m"
done
for d in "$@"; do scan "$d"; done
if [ $fail = 0 ]; then echo "retired: none"; fi
exit $fail
