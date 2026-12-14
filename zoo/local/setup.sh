#!/bin/sh
# A local runner's setup on a Mac or Linux: zoo/local/NAME/setup.py (what it installs, where, how big), run through uv as
# raea runs it on the runner's first use (raea_io_assets::run_setup). On Windows:
#   uv run --no-project --python 3.11 python -I zoo\local\NAME\setup.py
# uv: $UV, the one on the PATH, raea's own (~/.cache/raea-tools/uv), else on an Apple-silicon Mac tools/ensure.sh
# fetches that one now.
#   zoo/local/setup.sh NAME [ARGS...]      NAME: goo, matchmove, sao, splat, tokensynth
set -e
here=$(cd "$(dirname "$0")" && pwd)
name=${1:-}
[ -n "$name" ] && [ -f "$here/$name/setup.py" ] || { echo "setup: zoo/local/setup.sh NAME, a local runner: $(cd "$here" && ls */setup.py | sed 's|/setup.py||' | tr '\n' ' ')" >&2; exit 1; }
shift
own=${RAEA_TOOLS_CACHE:-$HOME/.cache/raea-tools}/uv/uv
UV=${UV:-$(command -v uv || true)}
[ -n "$UV" ] || [ ! -x "$own" ] || UV=$own
[ -n "$UV" ] || [ "$(uname -sm)" != "Darwin arm64" ] || UV=$("$here/../../tools/ensure.sh" uv)
[ -n "$UV" ] || { echo "$name setup: needs uv: install it (https://docs.astral.sh/uv), or let raea fetch its own on the model's first use" >&2; exit 1; }
export UV
exec "$UV" run -q --no-project --python 3.11 python -I "$here/$name/setup.py" "$@"
