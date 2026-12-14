#!/bin/bash
# raea's one retired-names gate. docs/system/glossary.tsv is the concepts and the word for each, for people to read;
# tools/legacy-names.tsv is what this gate refuses, each row the enforcement of one glossary decision: a name that is
# gone (a command, file or package raea's loop replaced, docs/goal.feature MK41, MK45) or a word kept for one sense
# only. A skill, a guide, the manual, help text or code that still says one teaches an agent a name that isn't there
# or a word in the wrong sense, so this fails on each, with its file and line and what to say instead.
#
#   tools/legacy-names.sh [DIR...]   this checkout and its submodules, and each DIR given (a raea-platform
#                                    or raea-feed checkout); CI runs it on this one
#
# Not held to it: what tools/legacy-names.skip.tsv names (the specs that say what was replaced, changelogs, dated records,
# the code that moves a plan.org to plan.ts once), and code that recognises an older raea by what it prints ("raea make
# status [DIR] ...", OLDER below).
set -euo pipefail
cd "$(dirname "$0")/.."

# each refused pattern and what to say instead, one per line: tools/legacy-names.tsv (ERE<TAB>say instead, and when a row
# holds back somewhere, a third column: the git pathspecs, space-separated, it doesn't hold, as where the glossary keeps
# the word, each named in its say); the
# files not held to any row and why: tools/legacy-names.skip.tsv (a git pathspec<TAB>why). Both sorted (LC_ALL=C sort),
# so two changes that each add a row land on different lines; an unsorted or doubled row fails.
for t in tools/legacy-names.tsv tools/legacy-names.skip.tsv; do
  max=2; [ "$t" = tools/legacy-names.tsv ] && max=3
  awk -F'\t' -v max=$max 'NF < 2 || NF > max || $1 == "" || $2 == "" || (NF == 3 && $3 == "") { print FILENAME ":" FNR ": not " (max == 3 ? "two or three" : "two") " tab-separated columns"; bad = 1 } END { exit bad }' "$t"
  LC_ALL=C sort -c -u "$t" || { echo "FAIL legacy names: $t isn't sorted (LC_ALL=C sort -u -o $t $t)"; exit 1; }
done
SKIP=()
while IFS=$'\t' read -r path _; do SKIP+=(":!$path"); done < tools/legacy-names.skip.tsv
# what an older raea prints, matched to say it's older
OLDER='make status \\?\[DIR'
# the old file the move keeps (host/plan.ts renames a plan.org to .raea/plan.org.was), as skills' generated files.md
# lists what host/plan.ts names
KEPT='plan\.org\.was'
# a removed scenario's history, which says the command it was (notice.feature NT12: --ask went with raea ask, and
# raea scene faults with the scene verbs), and a pull request or commit of the archived skills repository, cited as where a change was made
HISTORY='raea scene faults EDIT\.tsx --composition ID --ask N|raea-skills (PR )?(#[0-9]+|[a-z-]+ [0-9a-f]{7}([^0-9a-z]|$))'
# the alias a raea cloud box keeps for its own `raea words` (sdk/cloud/image/raea.sh, sdk/cloud/server/words.ts), where
# its comments say why
ALIAS='raea transcribe` (is the name agents reach for|and cut on guessed frames)'

fail=0
scan() {
  local dir=$1 sub=${2:-}
  while IFS=$'\t' read -r re say keep <&3; do
    local paths=() kept=()
    read -r -a paths <<<"$keep"
    for k in ${paths[@]+"${paths[@]}"}; do kept+=(":!$k"); done
    # a Mac's git grep -E has no \b (BSD regex, so every entry with one matched nothing there): a boundary is spelled
    # as the characters around it
    [[ $re == *'\b' ]] && re="${re%\\b}([^[:alnum:]_]|\$)"
    re=${re//\\b/(^|[^[:alnum:]_])}
    while IFS= read -r hit; do
      [ -n "$hit" ] || continue
      printf 'FAIL legacy name: %s%s: "%s" is retired; say %s\n' "${dir:+$dir/}" "$(cut -d: -f1,2 <<<"$hit")" "$(grep -oE "$re" <<<"$hit" | head -1)" "$say"
      fail=1
    done < <(git -C "${dir:-.}" grep -n -I -E $sub -e "$re" -- . "${SKIP[@]}" ${kept[@]+"${kept[@]}"} 2>/dev/null | grep -vE "$OLDER|$KEPT|$HISTORY|$ALIAS" || true)
  done 3< tools/legacy-names.tsv
}

# this checkout with what isn't committed yet, then each submodule as a repo of its own
scan "" --untracked
for m in $(git config -f .gitmodules --get-regexp '\.path$' | awk '{print $2}'); do
  [ -e "$m/.git" ] && scan "$m"
done
for d in "$@"; do scan "$d"; done
if [ $fail = 0 ]; then echo "legacy names: none"; fi
exit $fail
