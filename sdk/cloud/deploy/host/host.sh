#!/bin/bash
# A workspace's own render server, from a Mac or CI. HOST_SSH is the command that reaches it as root (ssh root@NAME, or
# a provider's gateway).
#
#   HOST_SSH=... deploy/host/host.sh new NUMBER ARCHIVE      a new server, all of it: the four below, then its way in
#
#   HOST_SSH=... deploy/host/host.sh setup              made or brought up to date (setup.sh)
#   HOST_SSH=... deploy/host/host.sh build ARCHIVE      a main build put on it, checked against ARCHIVE.sha256 (build.sh)
#   HOST_SSH=... deploy/host/host.sh indexer            the library's indexer, once modal/ingest/cloud-build.sh has bundled it
#   HOST_SSH=... deploy/host/host.sh connect NUMBER     its tunnel, and its workspace's token at the door (connect.sh)
#   HOST_SSH=... deploy/host/host.sh token NUMBER       what its workspace is put on it with (hosts.ts); needs no server
#   HOST_SSH=... deploy/host/host.sh health
set -euo pipefail
cd "$(dirname "$0")/.."
: "${HOST_SSH:?the command that reaches the server as root}"
case ${1:-} in
  new)
    [ -s "${3:?a number and an archive}.sha256" ] || { echo "raea host: no $3.sha256" >&2; exit 1; }
    modal/ingest/cloud-build.sh
    for step in setup "build $3" indexer "connect $2" health; do host/host.sh $step; done ;;
  connect) export HOST_SSH; host/connect.sh "${2:?a server number}" ;;
  token) host/connect.sh "${2:?a server number}" token ;;
  setup) COPYFILE_DISABLE=1 tar --exclude __pycache__ -cf - host modal | $HOST_SSH 'mkdir -p /srv/raea/deploy && tar -xf - -C /srv/raea/deploy --no-same-owner && bash /srv/raea/deploy/host/setup.sh' ;;
  build)
    archive=${2:?an archive}
    version=$(basename "$archive" -linux-x86_64.tar.gz)
    $HOST_SSH "bash /srv/raea/deploy/host/build.sh '${version#raea-}' '$(cut -d' ' -f1 "$archive.sha256")'" < "$archive" ;;
  indexer)
    [ -s modal/ingest/build/commit ] || { echo "raea host: run deploy/modal/ingest/cloud-build.sh first" >&2; exit 1; }
    COPYFILE_DISABLE=1 tar -cf - -C modal/ingest . | $HOST_SSH 'mkdir -p /srv/raea/indexer && tar -xf - -C /srv/raea/indexer --no-same-owner && cd /srv/raea/indexer \
      && { cat Dockerfile; printf "RUN apt-get install -y --no-install-recommends poppler-utils || { apt-get update && apt-get install -y --no-install-recommends poppler-utils; }\nCOPY build/cloud-cli.mjs build/cloud-server.mjs ./\n"; } > build/Dockerfile.host \
      && docker build -q -t raea-library:1 -f build/Dockerfile.host . > /dev/null && systemctl restart raea-host && echo "raea host: indexer of $(cut -c1-10 build/commit)"' ;;
  health) $HOST_SSH '. /etc/raea-host.env; curl -fsS --retry 10 --retry-connrefused --retry-delay 1 -H "authorization: Bearer $RAEA_CLOUD_TOKEN" localhost:8090/v1/health' ;;
  *) sed -n 2,14p host/host.sh; exit 2 ;;
esac
