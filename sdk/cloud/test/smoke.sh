#!/bin/bash
# raea cloud's end-to-end smoke test (docs/cloud.feature CL12): builds the image (unless IMAGE names one), starts it
# with test/echo-agent.mjs as its agent, and a second container (the agent VM) that hands its renders to the first as its
# GPU worker (CL15; both render on the CPU here), runs test/smoke.ts against them, and removes both, their volumes
# and their network.
#
#   test/smoke.sh RAEA_VERSION            the raea release the image installs
#   IMAGE=raea-cloud:dev test/smoke.sh    an image already built
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
v=${1:-${RAEA_VERSION:-}}
image=${IMAGE:-}
if [ -z "$image" ]; then
  [ -n "$v" ] || { echo "smoke: name the raea release to build (test/smoke.sh X.Y.Z), or IMAGE=an image already built"; exit 2; }
  image=raea-cloud:smoke
  docker build --platform linux/amd64 -f "$here/image/Dockerfile" --build-arg RAEA_VERSION="$v" --build-arg AGENTS="${AGENTS:-claude-acp}" -t "$image" "$here" || exit 1
fi
name=raea-cloud-smoke-$$
agent=$name-agent
token=$(openssl rand -hex 32)
boxtoken=$(openssl rand -hex 32)
port=${PORT:-18080}
agentport=$((port + 1))
cleanup() {
  docker rm -f "$name" "$agent" >/dev/null 2>&1
  docker volume rm "$name-home" "$agent-home" >/dev/null 2>&1
  docker network rm "$name" >/dev/null 2>&1
}
trap cleanup EXIT
docker network create "$name" >/dev/null || exit 1
docker run -d --platform linux/amd64 --name "$name" --network "$name" -p "127.0.0.1:$port:8080" -v "$name-home:/home/raea" \
  -v "$here/test:/opt/raea-cloud/test:ro" -e RAEA_CLOUD_TOKEN="$token" \
  -e RAEA_AGENT=custom -e RAEA_AGENT_CMD="node /opt/raea-cloud/test/echo-agent.mjs" "$image" >/dev/null || exit 1
docker run -d --platform linux/amd64 --name "$agent" --network "$name" -p "127.0.0.1:$agentport:8080" -v "$agent-home:/home/raea" \
  -v "$here/test:/opt/raea-cloud/test:ro" -e RAEA_CLOUD_TOKEN="$boxtoken" \
  -e RAEA_CLOUD_GPU_URL="http://$name:8080" -e RAEA_CLOUD_GPU_TOKEN="$token" \
  -e RAEA_AGENT=custom -e RAEA_AGENT_CMD="node /opt/raea-cloud/test/echo-agent.mjs" "$image" >/dev/null || exit 1
for c in "$name:$port" "$agent:$agentport"; do
  for _ in $(seq 1 120); do
    curl -fsS "http://127.0.0.1:${c#*:}/healthz" >/dev/null 2>&1 && break
    docker inspect -f '{{.State.Running}}' "${c%%:*}" 2>/dev/null | grep -q true || { docker logs "${c%%:*}"; exit 1; }
    perl -e 'select(undef,undef,undef,0.5)'
  done
done
# a symlink in the workspace that points out of it, for the path check
docker exec "$name" sh -c 'ln -sfn /etc "$HOME/work/out-link"'
node "$here/test/smoke.ts" "http://127.0.0.1:$port" "$token" "http://127.0.0.1:$agentport" "$boxtoken"
code=$?
echo "--- worker log"; docker logs "$name" 2>&1 | tail -8
echo "--- agent log"; docker logs "$agent" 2>&1 | tail -8
exit $code
