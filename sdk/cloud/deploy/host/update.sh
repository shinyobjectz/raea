#!/bin/bash
# This server brought to a commit of raea's: its own code, the agents' image and the library's, all built here from raea's
# public repo. raea-update.timer runs it for main's newest commit whose build passed; host.sh update for one it names.
# Nothing sends code to a server: it takes it, and holds no credential to do so. (raea itself comes by roll.sh.)
#
#   update.sh            main's newest built commit, once nothing renders; never back to an older one
#   update.sh COMMIT     that commit, now
#
# What doesn't answer afterwards is put back as it was, and the commit is not tried again: /v1/health says so
# (update_failed), and drift opens an issue.
set -euo pipefail
repo=shinyobjectz/raea src=/srv/raea/src failed=/srv/raea/update.failed on=/opt/raea-host/host/COMMIT
api() { curl -fsS --retry 3 -m 60 -H 'accept: application/vnd.github+json' "https://api.github.com/repos/$repo/$1"; }
g() { git -C "$src" "$@"; }
image() { docker image inspect -f '{{.Id}}' "$1" 2> /dev/null || true; }
farm() { printf 'header = "authorization: Bearer %s"\n' "$(sed -n 's/^RAEA_CLOUD_TOKEN=//p' /etc/raea-host.env)" | curl -fsS -K - -m 20 "http://127.0.0.1:8090$1"; }

# up, and as COMMIT when it has a raea to say it with (a new server has none yet)
answers() {
  for _ in $(seq 60); do
    if curl -fsS -m 5 http://127.0.0.1:8090/healthz > /dev/null 2>&1; then
      compgen -G '/srv/raea/farm/builds/*/VERSION' > /dev/null || return 0
      farm /v1/health 2> /dev/null | python3 -c 'import json, sys; sys.exit(json.load(sys.stdin)["server"] != sys.argv[1])' "$1" 2> /dev/null && return 0
    fi
    sleep 1
  done
  return 1
}

put() {  # put COMMIT: its code run from here on
  g checkout -q --detach "$1" || return 1
  echo "$1" > "$src/sdk/cloud/deploy/host/COMMIT"
  bash "$src/sdk/cloud/deploy/host/setup.sh" && answers "$1"
}

main() {
  mkdir -p /srv/raea
  exec 9> /srv/raea/update.lock
  flock -n 9 || { echo "raea update: another is at it"; exit 0; }
  local to=${1:-} now=""
  [ ! -s "$on" ] || now=$(cat "$on")
  [ -n "$to" ] || to=$(api 'actions/workflows/main.yml/runs?branch=main&status=success&per_page=1' | python3 -c 'import json, sys; print(json.load(sys.stdin)["workflow_runs"][0]["head_sha"])')
  [[ $to =~ ^[0-9a-f]{40}$ ]] || { echo "raea update: $to is no commit" >&2; exit 1; }
  [ "$to" != "$now" ] || { echo "raea update: on $to"; exit 0; }
  [ -n "${1:-}" ] || [ "$to" != "$(cat "$failed" 2> /dev/null)" ] || { echo "raea update: $to failed here"; exit 0; }
  command -v git > /dev/null || { apt-get -qq update; apt-get -qq install -y git > /dev/null; }
  command -v docker > /dev/null && docker buildx version > /dev/null 2>&1 || { apt-get -qq update; apt-get -qq install -y docker.io docker-buildx > /dev/null; }
  if [ ! -d "$src/.git" ]; then
    git clone -q --filter=tree:0 --no-checkout "https://github.com/$repo" "$src"
    g sparse-checkout set --no-cone /sdk/cloud/ /sdk/video/src/ /apps/app/package.json /apps/app/host/ /apps/app/src/lib/ /zoo/ids.tsv
  fi
  g fetch -q origin main "$to"
  # a commit put here by hand is ahead of the newest built one for a while
  if [ -z "${1:-}" ] && [ -n "$now" ] && g merge-base --is-ancestor "$to" "$now" 2> /dev/null; then echo "raea update: ahead of $to"; exit 0; fi

  echo "raea update: ${now:0:10} to ${to:0:10}"
  g checkout -q --detach "$to"
  local rev agent library host
  # the game kit tools at the last commit that changed them, so their layer is made again only then
  rev=$(api "commits?path=integrations/decompose&sha=$to&per_page=1" | python3 -c 'import json, sys; print(json.load(sys.stdin)[0]["sha"])')
  if ! { docker build -q --provenance=false --build-arg "DECOMPOSE_REV=$rev" -t raea-agent:next -f "$src/sdk/cloud/deploy/host/agent/Dockerfile" "$src/sdk/cloud" > /dev/null \
      && docker build -q --provenance=false -t raea-library:next -f "$src/sdk/cloud/deploy/host/indexer/Dockerfile" "$src" > /dev/null \
      && docker run --rm --network none --entrypoint node raea-agent:next --check /opt/raea-cloud/server/main.ts \
      && docker run --rm --network none raea-library:next node --check /app/cloud-cli.mjs; }; then
    echo "$to" > "$failed"
    echo "raea update: an image of ${to:0:10} couldn't be made; still on ${now:0:10}" >&2
    exit 1
  fi
  agent=$(image raea-agent:1) library=$(image raea-library:1) host=""
  [ -z "$now" ] || host=$(g rev-parse "$now:sdk/cloud/deploy/host" 2> /dev/null || true)
  if [ "$host" = "$(g rev-parse "$to:sdk/cloud/deploy/host")" ] && [ "$library" = "$(image raea-library:next)" ]; then
    # nothing the service runs has changed: the next agent starts from the new image
    docker tag raea-agent:next raea-agent:1
    echo "$to" > "$on"
  else
    # it starts again with it: a render would begin anew, so between two (an agent goes on, and is asked again)
    if [ -z "${1:-}" ] && ! farm /v1/health | python3 -c 'import json, sys; h = json.load(sys.stdin)["load"]; sys.exit(h["running"] + h["waiting"] > 0)'; then
      echo "raea update: something renders: later"
      exit 0
    fi
    docker tag raea-agent:next raea-agent:1
    docker tag raea-library:next raea-library:1
    if ! put "$to"; then
      echo "$to" > "$failed"
      echo "raea update: ${to:0:10} doesn't answer; back to ${now:0:10}" >&2
      [ -z "$agent" ] || docker tag "$agent" raea-agent:1
      [ -z "$library" ] || docker tag "$library" raea-library:1
      [ -z "$now" ] || put "$now" || echo "raea update: nor does ${now:0:10}" >&2
      exit 1
    fi
  fi
  rm -f "${failed:?}"
  docker image prune -f > /dev/null
  echo "raea update: on ${to:0:10}"
}
main "$@"
