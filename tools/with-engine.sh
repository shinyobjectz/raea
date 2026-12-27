#!/bin/bash
# The tests that need raea itself, on a build of it. A pull request has no build, so each skips itself in the gates, and
# nothing said when one went stale: a scene's clear colour was tested against a rule changed in November until 12-26.
# drift.yml runs this once a day on main's newest Linux build; main-macos.yml on the Mac build it made, where a GPU draws.
#   tools/with-engine.sh RAEA [--no-gpu]     --no-gpu leaves out the files that draw
set -uo pipefail
cd "$(dirname "$0")/.."
RAEA_BIN=$(realpath "${1:?usage: with-engine.sh RAEA [--no-gpu]}") || exit 2
export RAEA_BIN
[ -x "$RAEA_BIN" ] || { echo "with-engine: $RAEA_BIN doesn't run" >&2; exit 2; }
draws=(ambient-zero animate-held holder-clear layered-clear look-switch)
for d in sdk/react/js sdk/raea apps/app; do (cd $d && bun install --frozen-lockfile --silent) || exit 2; done
rc=0
# run NAME DIR CMD...: CMD in DIR, its failure kept and the rest still run
run() { echo "== $1"; (cd "$2" && "${@:3}") || { echo "FAIL with-engine: $1"; rc=1; }; }
run "the app's host" apps/app node_modules/.bin/vitest run host
run "the command line" apps/cli bun test conformance
run "solids, inside the engine" . "$RAEA_BIN" test sdk/raea/conformance/solid.test.ts
run "the ECS, inside the engine" . "$RAEA_BIN" test sdk/raea/conformance/ecs.test.tsx
[ "${2:-}" = --no-gpu ] || run "what the SDK draws" sdk/raea bun test "${draws[@]/#/conformance/}"
exit $rc
