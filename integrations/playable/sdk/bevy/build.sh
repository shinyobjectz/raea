#!/usr/bin/env bash
# Bevy's PBR programs for a playable (integrations/playable/specs/playables.feature PA11): integrations/playable/tools/bevy-glsl composes Bevy's mesh, pbr and
# prepass shaders with WebGL2's defs and translates them to GLSL ES 3.00, into integrations/playable/sdk/src/host/bevy/programs.ts,
# with the hash of what they were made from beside it (programs.from). integrations/playable/crates/playable's test fails when Bevy's shaders
# or the translator change and this isn't run.
# usage: bash integrations/playable/sdk/bevy/build.sh [TARGET_DIR]
set -euo pipefail
root=$(cd "$(dirname "$0")/../../../.." && pwd)
target=${1:-$root/target/bevy-glsl}
out=$root/integrations/playable/sdk/src/host/bevy
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
cargo run -q --release --manifest-path "$root/integrations/playable/tools/bevy-glsl/Cargo.toml" --target-dir "$target" -- "$root" "$work"
cp "$work/programs.ts" "$out/programs.ts"
bash "$root/integrations/playable/sdk/bevy/from.sh" > "$out/programs.from"
echo "programs.ts: $(wc -c < "$out/programs.ts" | tr -d ' ') bytes, $(gzip -9c "$out/programs.ts" | wc -c | tr -d ' ') gzipped"
