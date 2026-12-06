#!/usr/bin/env bash
# The oracle for tools/cycles-port: Cycles' kernel at a pinned commit (a sparse clone, cached in ~/.cache/raea/cycles),
# built on the CPU as plain C++ (clang++, C++20; one stub stands in for TBB), run once into oracle.json beside this file.
#   tools/cycles-port/oracle.sh        then   deno run --allow-read tools/cycles-port/check.ts
set -euo pipefail
COMMIT=6ea3d9bcd81a24e880f3b0cb71863cc8077c3288   # github.com/blender/cycles main, 2026-11-16
here=$(cd "$(dirname "$0")" && pwd)
cache="${XDG_CACHE_HOME:-$HOME/.cache}/raea/cycles/$COMMIT"
if [ ! -f "$cache/src/kernel/closure/bsdf_microfacet.h" ]; then
  rm -rf "${cache:?}"
  mkdir -p "$cache"
  git -C "$cache" init -q
  git -C "$cache" remote add origin https://github.com/blender/cycles.git
  git -C "$cache" sparse-checkout set src/kernel src/util
  git -C "$cache" fetch -q --depth 1 --filter=blob:none origin "$COMMIT"
  git -C "$cache" checkout -q FETCH_HEAD
fi
stub=$(mktemp -d)
trap 'rm -rf "${stub:?}"' EXIT
mkdir -p "$stub/tbb"
printf 'namespace tbb { struct spin_mutex { void lock() {} void unlock() {} struct scoped_lock { scoped_lock(spin_mutex &) {} }; }; }\n' > "$stub/tbb/spin_mutex.h"
neon=()
[ "$(uname -m)" = arm64 ] && neon=(-include arm_neon.h)
clang++ -std=c++20 -O1 ${neon[@]+"${neon[@]}"} -I "$stub" -I "$cache/src" \
  -DCCL_NAMESPACE_BEGIN='namespace ccl {' -DCCL_NAMESPACE_END='}' -DCYCLES_COMMIT="\"$COMMIT\"" \
  "$here/oracle.cpp" -o "$stub/oracle"
"$stub/oracle" > "$here/oracle.json"
echo "oracle.json: Cycles $COMMIT, $(wc -c < "$here/oracle.json" | tr -d ' ') bytes"
