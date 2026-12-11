#!/usr/bin/env bash
# raea/ecs's world as wasm for a playable (integrations/playable/specs/playables.feature PA12): engine/runtime/ecs built for wasm32-unknown-unknown
# as a cdylib, size-optimised (wasm-opt -Oz when it's here), into integrations/playable/sdk/src/host/ecs.wasm, with the hash of what
# it was built from beside it (ecs.wasm.from). integrations/playable/crates/playable's test fails when engine/runtime/ecs changes and this isn't run.
# usage: bash integrations/playable/sdk/ecs/build.sh [TARGET_DIR]
set -euo pipefail
root=$(cd "$(dirname "$0")/../../../.." && pwd)
target=${1:-$root/target}
out=$root/integrations/playable/sdk/src/host
cargo rustc --manifest-path "$root/Cargo.toml" -p raea-runtime-ecs --lib --crate-type cdylib --target wasm32-unknown-unknown \
  --profile release --target-dir "$target" \
  --config 'profile.release.opt-level="z"' --config 'profile.release.lto=true' --config 'profile.release.codegen-units=1' \
  --config 'profile.release.panic="abort"' --config 'profile.release.strip=true' --config 'profile.release.debug=false'
wasm=$target/wasm32-unknown-unknown/release/raea_runtime_ecs.wasm
if command -v wasm-opt > /dev/null; then wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals "$wasm" -o "$out/ecs.wasm"; else cp "$wasm" "$out/ecs.wasm"; fi
bash "$root/integrations/playable/sdk/ecs/from.sh" > "$out/ecs.wasm.from"
echo "ecs.wasm: $(wc -c < "$out/ecs.wasm" | tr -d ' ') bytes, $(gzip -9c "$out/ecs.wasm" | wc -c | tr -d ' ') gzipped"
