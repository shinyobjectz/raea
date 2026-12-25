#!/bin/bash
# A main build on stdin put on this server: build.sh VERSION SHA256, by host.sh or the server itself (farm_host.py
# /v1/builds). It's used from the next job and the next agent on; the newest three are kept, and any a running one is on.
set -euo pipefail
version=${1:?} sha=${2:?} short=${1##*main.}
[[ $short =~ ^[0-9a-f]{10}$ ]] || { echo "raea host: $version is no main build" >&2; exit 1; }
root=${RAEA_HOST_ROOT:-/srv/raea/farm}
new=$(mktemp -d "$root/build.XXXXXX")
trap 'rm -rf "${new:?}"' EXIT
cat > "$new/archive"
echo "$sha  $new/archive" | sha256sum -c - > /dev/null
mkdir "$new/raea"
tar -xzf "$new/archive" -C "$new/raea" --strip-components=1 --no-same-owner
[ "$("$new/raea/bin/raea" --version)" = "$version" ]
echo "$version" > "$new/raea/VERSION"
chmod -R a+rX "$new/raea"
[ "$(id -u)" != 0 ] || chown -R raea-host: "$new/raea"
[ -d "$root/builds/$short" ] || mv "$new/raea" "$root/builds/$short"
touch "$root/builds/$short"
used=$(docker ps -q | xargs -r docker inspect -f '{{range .Mounts}}{{.Source}} {{end}}')
ls -dt "$root"/builds/*/ | tail -n +4 | while read -r old; do [[ $used == *"${old%/}"* ]] || rm -rf "${old:?}"; done
echo "raea host: on $version"
