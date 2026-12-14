#!/usr/bin/env bash
# Builds CUE4Parse-Natives (ACL animation decompression; MIT) for this machine and puts it beside ue-export's build.
# CUE4Parse's NuGet package carries no native library, and UE5 games compress clips with ACL.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${1:-$here/.natives}"
rev=master
if [ ! -d "$work/CUE4Parse-Natives" ]; then
  git clone -q --depth 1 --filter=blob:none --sparse --branch "$rev" https://github.com/FabianFG/CUE4Parse.git "$work"
  git -C "$work" sparse-checkout set CUE4Parse-Natives
  git -C "$work" submodule update --init --depth 1 CUE4Parse-Natives/ACL/external/acl
  git -C "$work/CUE4Parse-Natives/ACL/external/acl" submodule update --init --depth 1 external/rtm
fi
src="$work/CUE4Parse-Natives"
# newer clang rejects ACL's `template` keyword without an argument list
cmake -S "$src" -B "$src/build" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_FLAGS="-Wno-missing-template-arg-list-after-template-kw" >/dev/null
cmake --build "$src/build" -j 4 >/dev/null
out="$here/bin/Release/net10.0"
mkdir -p "$out"
cp "$src"/build/CUE4Parse-Natives.* "$out/"
echo "natives: $(ls "$src"/build/CUE4Parse-Natives.*) -> $out"
