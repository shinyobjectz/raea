#!/bin/sh
# The desktop's bundle and the web's dashboard are one build (docs plan: one UI): every apps/dashboard module the
# desktop's page reaches (V3_MODULES, v3/build.mjs) is the file the web deploys (apps/dashboard/dist), byte for byte.
# Only raeaDesktop (set by v3/desktop.ts, not a module) and noVNC's stand-in (build.mjs, not a file) differ.
#   sh apps/app/v3/same.sh MODULES   after bun apps/dashboard/build.ts and V3_MODULES=MODULES node v3/build.mjs
set -eu
d=$(cd "$(dirname "$0")/../../dashboard" && pwd)
n=0
for m in $(grep "^$d/" "${1:?usage: same.sh MODULES}" | grep -v "^$d/dist/"); do
  r=${m#"$d"/}
  cmp -s "$m" "$d/dist/$r" || { echo "desktop: apps/dashboard/$r is in the desktop's bundle but not the web's dist as it is"; exit 1; }
  n=$((n + 1))
done
[ "$n" -gt 0 ] || { echo "desktop: the bundle reached no apps/dashboard module (is V3_MODULES the build's?)"; exit 1; }
echo "desktop: the $n apps/dashboard modules its bundle reaches are the web's"
