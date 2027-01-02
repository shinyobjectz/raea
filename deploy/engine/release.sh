#!/usr/bin/env bash
# A release, made ready in a folder on the Mac that holds the keys: Windows' and Linux's from a run of release.yml, and
# the Mac's packed, signed and seen by Apple here. It publishes nothing.
#
#   deploy/engine/release.sh VERSION RUN FOLDER
# It wants APPLE_SIGNING_IDENTITY, APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH.
# Windows is signed too where RAEA_SIGN_ACCOUNT is set, which needs az login, jsign and osslsigncode. See signing.md.
set -euo pipefail
version=${1:?version, as 0.3.0} run=${2:?the run of release.yml} to=${3:?a folder}
cd "$(dirname "$0")/../.."
: "${APPLE_SIGNING_IDENTITY:?}" "${APPLE_API_KEY_PATH:?}"
mkdir -p "$to" && to=$(cd "$to" && pwd)
from=$(mktemp -d)
trap 'rm -rf "${from:?}"' EXIT
repo=${RAEA_REPO:-shinyobjectz/raea}
# Bind the signing request to the successful release workflow for this checkout.
test "$(gh run view "$run" -R "$repo" --json workflowName,headSha,conclusion --jq '[.workflowName,.headSha,.conclusion]|join(" ")')" = "release $(git rev-parse HEAD) success" || {
  echo "Check out the exact commit of a successful release run before signing." >&2
  exit 1
}
gh run download "$run" -R "$repo" -D "$from" -n windows-x86_64 -n linux-x86_64
windows=$(find "$from" -name '*.zip')
if [ -n "${RAEA_SIGN_ACCOUNT:-}" ]; then
  bun deploy/engine/sign-windows.mjs "$windows" "$from/signed.zip" "$version"
  windows=$from/signed.zip
else
  echo "Windows isn't signed: RAEA_SIGN_ACCOUNT isn't set. See signing.md." >&2
fi
cp "$windows" "$to/raea-$version-windows-x86_64.zip"
cp "$(find "$from" -name '*.tar.gz')" "$to/raea-$version-linux-x86_64.tar.gz"
[ -x deploy/out/ffmpeg/ffmpeg ] || deploy/engine/ffmpeg.sh deploy/out/ffmpeg
bun deploy/engine/pack.mjs deploy/out/ffmpeg
# GitHub's Macs can't try these: a video drawn on where it lies looks as it does the other way, and so does light
# followed by the chip's own ray tracing. By this Mac's Bun: the signed one opens only what's signed with it
PATH=$PWD/deploy/out/raea/share/raea/bin:$PATH "$(command -v bun)" test --timeout 120000 tests/unit/place.test.mjs tests/unit/rays.test.mjs
ditto -c -k --keepParent deploy/out/raea "$from/mac.zip"
xcrun notarytool submit "$from/mac.zip" --wait --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" | tee "$from/said"
grep -q "status: Accepted" "$from/said"
cp deploy/out/raea.tar.gz "$to/raea-$version-macos-arm64.tar.gz"
cd "$to"
for f in "raea-$version"-*.zip "raea-$version"-*.tar.gz; do shasum -a 256 "$f" >"$f.sha256"; done
ls -l
