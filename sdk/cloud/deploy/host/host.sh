#!/bin/bash
# A workspace's own server, from a Mac or CI. HOST_SSH is the command that reaches it as root: at first the provider's
# way in, and from `connect` on deploy/host/ssh.sh NUMBER, over the server's own tunnel.
#
#   HOST_SSH=... deploy/host/host.sh new NUMBER ARCHIVE      a new server, all of it: the steps below, in the order it takes them
#
#   HOST_SSH=... deploy/host/host.sh setup              made or brought up to date (setup.sh)
#   HOST_SSH=... deploy/host/host.sh build ARCHIVE      a main build put on it, checked against ARCHIVE.sha256 (build.sh)
#   HOST_SSH=... deploy/host/host.sh models             raea's own models, from this Mac's, and its sound effects' model
#   HOST_SSH=... deploy/host/host.sh indexer            the library's indexer, once host/indexer/cloud-build.sh has bundled it
#   HOST_SSH=... deploy/host/host.sh agent              the image an agent's machine starts from (agent/Dockerfile)
#   HOST_SSH=... deploy/host/host.sh connect NUMBER     its tunnel, and its workspace's token at the door (connect.sh)
#   HOST_SSH=... deploy/host/host.sh harden             root by our keys only, the provider's user and desktop off (harden.sh)
#   HOST_SSH=... deploy/host/host.sh token NUMBER       what the door takes for it (raea cloud makes the same from SERVERS_KEY); needs no server
#   HOST_SSH=... deploy/host/host.sh health
set -euo pipefail
cd "$(dirname "$0")/.."
: "${HOST_SSH:?the command that reaches the server as root}"
case ${1:-} in
  new)
    [ -s "${3:?a number and an archive}.sha256" ] || { echo "raea host: no $3.sha256" >&2; exit 1; }
    host/indexer/cloud-build.sh
    for step in setup "build $3" agent models indexer "connect $2"; do host/host.sh $step; done
    export HOST_SSH="$PWD/host/ssh.sh $2"
    host/host.sh harden && host/host.sh health ;;
  connect) export HOST_SSH; host/connect.sh "${2:?a server number}" ;;
  token) host/connect.sh "${2:?a server number}" token ;;
  setup)
    git rev-parse HEAD > host/COMMIT
    COPYFILE_DISABLE=1 tar --exclude __pycache__ --exclude host/indexer -cf - host | $HOST_SSH 'mkdir -p /srv/raea/deploy && tar -xf - -C /srv/raea/deploy --no-same-owner && bash /srv/raea/deploy/host/setup.sh' ;;
  build)
    archive=${2:?an archive}
    version=$(basename "$archive" -linux-x86_64.tar.gz)
    $HOST_SSH "bash /srv/raea/deploy/host/build.sh '${version#raea-}' '$(cut -d' ' -f1 "$archive.sha256")'" < "$archive" ;;
  indexer)
    [ -s host/indexer/build/commit ] || { echo "raea host: run deploy/host/indexer/cloud-build.sh first" >&2; exit 1; }
    COPYFILE_DISABLE=1 tar -cf - -C host/indexer . | $HOST_SSH 'mkdir -p /srv/raea/indexer && tar -xf - -C /srv/raea/indexer --no-same-owner && cd /srv/raea/indexer \
      && { cat Dockerfile; printf "RUN apt-get install -y --no-install-recommends poppler-utils || { apt-get update && apt-get install -y --no-install-recommends poppler-utils; }\nCOPY build/cloud-cli.mjs build/cloud-server.mjs ./\n"; } > build/Dockerfile.host \
      && docker build -q -t raea-library:1 -f build/Dockerfile.host . > /dev/null && systemctl restart raea-host && echo "raea host: indexer of $(cut -c1-10 build/commit)"' ;;
  models)
    # what runs on Linux of each model no public source serves as raea runs it (zoo/zoo.tsv's cloud rows)
    (cd "${RAEA_MODELS:-$HOME/.local/share/raea-models}" && COPYFILE_DISABLE=1 tar -cf - beat-this/beat_this_small0.onnx htdemucs/htdemucs_core.onnx silero-vad/silero_vad.onnx \
      transnetv2/{transnetv2.onnx,LICENSE,SOURCE.txt} yamnet/{yamnet.onnx,yamnet_class_map.csv} soma/{body,mannequin,LICENSE,SOMA_neutral.npz,SOMA_template_rig.usda} \
      garments/{garment-words.npz,soma_sdf.npz} overlay-seg/{overlay-seg.bpk,cut.json}) | $HOST_SSH 'mkdir -p /srv/raea/models/raea && tar -xf - -C /srv/raea/models/raea --no-same-owner && chmod -R a+rX /srv/raea/models'
    COPYFILE_DISABLE=1 tar --exclude __pycache__ --exclude .venv -cf - -C ../../../zoo local | $HOST_SSH 'rm -rf /srv/raea/zoo && mkdir -p /srv/raea/zoo && tar -xf - -C /srv/raea/zoo --no-same-owner
      # its Python beside it, so it runs wherever /models is mounted
      [ -f /srv/raea/models/sao/.ready ] || docker run --rm --user 0 --entrypoint sh -v /srv/raea/models:/models -v /srv/raea/zoo:/zoo -e HOME=/tmp/home -e RAEA_SAO=/models/sao -e RAEA_SAO_FROM=/nonexistent -e RAEA_SAO_BACKEND=onnx \
        -e UV_PYTHON_INSTALL_DIR=/models/uv-python -e UV_PYTHON_PREFERENCE=only-managed -e UV_CACHE_DIR=/tmp/uv raea-agent:1 -c "curl -LsSf https://astral.sh/uv/0.8.0/install.sh | UV_INSTALL_DIR=/usr/local/bin sh > /dev/null 2>&1; sh /zoo/local/setup.sh sao" > /dev/null
      chmod -R a+rX /srv/raea/models && echo "raea host: models"' ;;
  agent)
    cd ..
    # the game kit tools at the last commit that changed them, so their layer is made again only then
    rev=$(gh api 'repos/shinyobjectz/raea/commits?path=integrations/decompose&sha=main&per_page=1' -q '.[0].sha')
    [ -n "$rev" ] || { echo "raea host: no commit of integrations/decompose" >&2; exit 1; }
    COPYFILE_DISABLE=1 tar --exclude node_modules -cf - package.json package-lock.json server src image deploy/git deploy/host/agent | $HOST_SSH "rm -rf /srv/raea/agent-src && mkdir -p /srv/raea/agent-src && tar -xf - -C /srv/raea/agent-src --no-same-owner && cd /srv/raea/agent-src \
      && docker build -q --build-arg DECOMPOSE_REV=$rev -t raea-agent:1 -f deploy/host/agent/Dockerfile . > /dev/null && docker image prune -f > /dev/null && echo 'raea host: agent image'" ;;
  harden) $HOST_SSH 'bash -s' < host/harden.sh ;;
  health) $HOST_SSH '. /etc/raea-host.env; curl -fsS --retry 10 --retry-connrefused --retry-delay 1 -H "authorization: Bearer $RAEA_CLOUD_TOKEN" localhost:8090/v1/health' ;;
  *) sed -n 2,17p host/host.sh; exit 2 ;;
esac
