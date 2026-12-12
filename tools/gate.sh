#!/bin/bash
# raea's one gate: every repo-wide check that needs no GPU, in one list that CI (ci.yml's gates job) and agents both
# run, so the list is kept once. Each step prints PASS or FAIL with its time; the script fails if any step failed, after
# running them all. The Mac-only steps (GPU frames, P26, the release binary) stay in the maintainers' L1.
#   tools/gate.sh            every step
#   tools/gate.sh NAME...    only the steps whose names contain one of NAME (e.g. tools/gate.sh system zoo)
set -u
cd "$(dirname "$0")/.." || exit 2
fail=0
step() {
  local what=$1; shift
  if [ ${#only[@]} -gt 0 ]; then
    local o hit=0; for o in "${only[@]}"; do case $what in *"$o"*) hit=1 ;; esac; done; [ $hit = 1 ] || return 0
  fi
  local t=$SECONDS
  if "$@"; then echo "gate: PASS $what ($((SECONDS - t))s)"; else echo "gate: FAIL $what ($((SECONDS - t))s)" >&2; fail=1; fi
}
only=("$@")

# what docs/system/ says: the broken register's probes (a fixed defect back fails), the special-case census
step system bash tools/system.sh check
# every model the code names has a zoo row (zoo/README.md)
step zoo bash zoo/check.sh --code
# the typed prompt functions' request snapshots and runtimes (zoo/fns), and check.sh catching each kind of model
step "zoo tests" sh -c 'cd zoo && bun test'
# raea/story, whose tests also hold the zoo functions it calls to the story's own schema and example
step "story tests" sh -c 'cd sdk/story && bun test test'
step layers bash tools/layers.sh
step names bash tools/names.sh
# nothing names what raea's one loop replaced (docs/goal.feature MK41)
step "legacy names" bash tools/legacy-names.sh
step size bash tools/size.sh
step one-version bash tools/one-version.sh
step no-void bash tools/no-void.sh
step dupes bash tools/dupes.sh
step "unused dependencies" cargo shear --color never --deny-warnings
step tasks bash tools/rask.sh check
# sdk-coverage reads csstype and @types/react from sdk/raea's packages, and sdk/app (sdk/goal's tests import it)
# reaches react through its node_modules link to them
step "sdk packages" sh -c 'cd sdk/raea && bun install --frozen-lockfile --silent'
step "sdk coverage" bash tools/sdk-coverage --check
step "sdk props" bash tools/sdk-props.sh --check
step taxonomy bash tools/taxonomy.sh --check
# the check itself (raea check's runner and packs)
step "check tests" sh -c 'cd sdk/goal && bun test test'
step "skill references" bash tools/skills.sh check-gen
step skills cargo run -q -p raea-skillcheck -- --skills skills
exit $fail
