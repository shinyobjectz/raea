#!/usr/bin/env bash
# The library that has a video's frames drawn on where they lie (frames.cpp), for this Mac or Linux: into FOLDER, beside the
# FFmpeg it goes with. It's told of Dawn by the headers of the very one @kmamal/gpu was made from.
#   deploy/engine/frames.sh FOLDER
# It wants a C++ compiler, python3 and FFmpeg's own headers: a Mac's are in FFMPEG_HEADERS. On Ubuntu:
#   apt install g++ pkg-config python3-venv libavfilter-dev libavformat-dev libva-dev
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
to=$(mkdir -p "${1:?FOLDER}" && cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
gpu=node_modules/@kmamal/gpu/package.json
[ -f "$to/../$gpu" ] && gpu=$to/../$gpu || gpu=$here/../../$gpu
dawn=$(sed -n 's/.*"commit": "\(.*\)"/\1/p' "$gpu" | tail -1)
: "${dawn:?}"
if [ -z "${DAWN_HEADERS:-}" ]; then
  python3 -m venv "$work/tools" && "$work/tools/bin/pip" -q install --disable-pip-version-check jinja2==3.1.6
  git clone -q --filter=blob:none --no-checkout https://dawn.googlesource.com/dawn "$work/dawn"
  git -C "$work/dawn" sparse-checkout set --no-cone /generator/ /src/dawn/dawn.json
  git -C "$work/dawn" checkout -q "$dawn"
  (cd "$work/dawn" && "$work/tools/bin/python" generator/dawn_json_generator.py --template-dir generator/templates --root-dir . \
    --output-dir "$work" --dawn-json src/dawn/dawn.json --targets headers)
  DAWN_HEADERS=$work/include
  : >"$DAWN_HEADERS/dawn/dawn_version.h"
fi
flags=(-std=c++20 -O2 -shared -fPIC -fvisibility=hidden -I"$DAWN_HEADERS")
if [ "$(uname -s)" = Darwin ]; then
  export MACOSX_DEPLOYMENT_TARGET=14.0
  # the libraries beside it, by the names they're asked for by
  clang++ "${flags[@]}" ${FFMPEG_HEADERS:+-I"$FFMPEG_HEADERS"} "$here/frames.cpp" -o "$to/frames.dylib" \
    "$to"/libav{format,codec,filter,util}.*.dylib -framework CoreVideo -framework IOSurface \
    -install_name @loader_path/frames.dylib
  strip -x "$to/frames.dylib"
else
  with=$(pkg-config --cflags --libs libavformat libavcodec libavfilter libavutil libva)
  # shellcheck disable=SC2086
  g++ "${flags[@]}" "$here/frames.cpp" -o "$to/frames.so" $with -ldl
  strip --strip-unneeded "$to/frames.so"
fi
