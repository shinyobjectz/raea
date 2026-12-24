#!/bin/bash
# A main build on stdin put on this server: build.sh VERSION SHA256. The service uses it from its next job; the newest
# three are kept, so a box still on an older one is served by its own.
set -euo pipefail
version=${1:?} sha=${2:?} short=${1##*main.}
[[ $short =~ ^[0-9a-f]{10}$ ]] || { echo "raea host: $version is no main build" >&2; exit 1; }
builds=/srv/raea/farm/builds
new=$(mktemp -d /srv/raea/build.XXXXXX)
trap 'rm -rf "${new:?}"' EXIT
cat > "$new/archive"
echo "$sha  $new/archive" | sha256sum -c --quiet
mkdir "$new/raea"
tar -xzf "$new/archive" -C "$new/raea" --strip-components=1 --no-same-owner
[ "$("$new/raea/bin/raea" --version)" = "$version" ]
echo "$version" > "$new/raea/VERSION"
chmod -R a+rX "$new/raea"
[ -d "$builds/$short" ] || mv "$new/raea" "$builds/$short"
touch "$builds/$short"
ls -dt "$builds"/*/ | tail -n +4 | while read -r old; do rm -rf "${old:?}"; done
echo "raea host: on $version"
