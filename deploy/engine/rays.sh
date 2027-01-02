#!/usr/bin/env bash
# sdk/rays/{rays,clean}.slang for WebGPU, and the library that runs it on a chip's own ray tracing (rays/rays.cpp).
#   deploy/engine/rays.sh code            writes sdk/rays/{rays,clean}.wgsl, after a change to the Slang
#   deploy/engine/rays.sh same            whether they're what the Slang makes
#   deploy/engine/rays.sh library FOLDER  the library and the Slang compiler it needs, into FOLDER, and what a Mac's Neural Engine runs
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
at=$here/../../sdk/rays
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
if [ "${1:?code, same or library}" = library ]; then
  to=${2:?FOLDER}
  mkdir -p "$to"
  MACOSX_DEPLOYMENT_TARGET=14.0 cmake -S "$here/rays" -B "$work" -DCMAKE_BUILD_TYPE=Release ${RHI:+-DFETCHCONTENT_SOURCE_DIR_RHI="$RHI"} >"$work/said" || { cat "$work/said"; exit 1; }
  # With Makefiles a bare --parallel starts every compiler at once and exhausts the Mac runner.
  cmake --build "$work" --config Release --target rays --parallel "${CMAKE_BUILD_PARALLEL_LEVEL:-4}" >"$work/said" || { tail -40 "$work/said"; exit 1; }
  slang=$work/_deps/slang-src
  case "$(uname -s)" in
    Darwin)
      cp "$work/rays.dylib" "$slang"/lib/libslang-compiler.0.*.dylib "$to/"
      # the network for the Neural Engine, from the same numbers. By the system's Python: Apple's tools install on a newer one
      # without what they need to write it
      "${PYTHON:-/usr/bin/python3}" -m venv "$work/tools"
      "$work/tools/bin/pip" -q install --disable-pip-version-check --only-binary :all: coremltools==9.0 zstandard
      "$work/tools/bin/python" "$here/rays/neural.py" "$at/clean.tza" "$to" >"$work/said" 2>&1 || { cat "$work/said"; exit 1; }
      ;;
    Linux) cp "$work/rays.so" "$slang"/lib/libslang-compiler.so.0.* "$to/" ;;
    *) cp "$work/Release/rays.dll" "$slang"/bin/slang-compiler.dll "$to/" ;;
  esac
  cp "$slang/LICENSE" "$to/slang-LICENSE.txt"
  exit
fi
v=2026.24.2
if [ -z "${SLANGC:-}" ]; then
  case "$(uname -s)" in
    Darwin) of=macos-aarch64 sum=e32ec16326f23a1fe707d8006c185497f74e85075645ecf87c628d7d7b1f362f ;;
    *) of=linux-x86_64 sum=3f44ec49175057f46ec4391d632c0ee32088e44c84b621694f744684cf39bafc ;;
  esac
  curl -fsSL --retry 5 "https://github.com/shader-slang/slang/releases/download/v$v/slang-$v-$of.tar.gz" -o "$work/slang.tar.gz"
  echo "$sum  $work/slang.tar.gz" | shasum -a 256 -c - >/dev/null
  tar -xzf "$work/slang.tar.gz" -C "$work"
  SLANGC=$work/bin/slangc
fi
make() { "$SLANGC" "$at/$1.slang" -entry "$2" "${@:4}" -target wgsl -stage compute -line-directive-mode none -o "$work/one" && { echo "//// $3" && cat "$work/one"; } >>"$work/$1.wgsl"; }
for e in trace keep share show; do make rays $e $e; done
for e in parts expose enter halve gather fold flat; do make clean $e $e; done
for e in enter halve gather fold flat; do make clean $e ${e}16 -DHALF; done
for f in rays clean; do
  if [ "$1" = same ]; then cmp "$work/$f.wgsl" "$at/$f.wgsl"; else cp "$work/$f.wgsl" "$at/$f.wgsl"; fi
done
