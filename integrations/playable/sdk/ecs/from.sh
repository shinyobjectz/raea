#!/usr/bin/env bash
# what ecs.wasm is built from (build.sh): engine/runtime/ecs's sources and manifest, and the Bevy it's on (Cargo.lock's line)
set -euo pipefail
root=$(cd "$(dirname "$0")/../../../.." && pwd)
{ cat "$root"/engine/runtime/ecs/Cargo.toml "$root"/engine/runtime/ecs/src/*.rs; grep -A1 '^name = "bevy_ecs"$' "$root/Cargo.lock"; } | shasum -a 256 | cut -c1-64
