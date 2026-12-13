#!/bin/bash
# raea's Modal apps in one workspace, made from nothing (docs/cloud-render.feature CR20). From sdk/cloud:
#
#   MODAL_PROFILE=raea deploy/modal/workspace.sh          secrets, volumes, weights and the apps, each one checked
#   MODAL_PROFILE=raea deploy/modal/workspace.sh check    the apps' health only
#   MODAL_PROFILE=raea deploy/modal/workspace.sh rotate   all of it, with a new farm token (then deploy/fly/box.sh
#                                                         latest, or up NAME, takes it to every box)
#
# What it makes in the workspace: the secret raea-farm (its token: the one the workspace's farm already has, a new one
# only at the first run or with rotate, so running it again changes nothing a box holds); the volume raea-models
# (zoo/modal/models.sh); TripoSG in raea-headgen-weights, fetched inside Modal (zoo/modal/weights.py); and the app
# raea-farm. Its URL and token go in ~/.config/raea-cloud/modal-PROFILE.env (mode 600). On this machine, once it
# answers, ~/.config/raea-cloud/farm.env names the new farm. (raea-step and raea-comfy, ComfyUI's apps, were cut with
# ComfyUI on 12-13.)
set -euo pipefail
cd "$(dirname "$0")/../.."
. deploy/modal/guard.sh
modal_guard
P=$MODAL_PROFILE
ROOT=$(git rev-parse --show-toplevel)
CONF=$HOME/.config/raea-cloud
URLS=$CONF/modal-$P.env
tmp=$(mktemp -d)
trap 'rm -rf "${tmp:?}"' EXIT
mkdir -p "$CONF"

say() { echo "workspace $P: $*"; }
# a deploy's first web URL in this workspace
deploy() {
  local out
  out=$(modal deploy "$@" 2>&1) || { echo "$out" | tail -20; return 1; }
  echo "$out" | grep -oE "https://$P--[a-z0-9-]+(\.[a-z0-9-]+)*\.modal\.run" | head -1
}
# KEY=VALUE into a file only this user reads
keep() { (umask 077 && touch "$1" && { grep -v "^$2=" "$1" >"$1.new" || true; } && echo "$2=$3" >>"$1.new" && mv "$1.new" "$1"); }

check() {
  local ok=0 farm
  [ -f "$URLS" ] || { say "nothing deployed yet ($URLS)"; return 1; }
  farm=$(sed -n 's/^RAEA_FARM_URL=//p' "$URLS")
  if curl -fsS -m 120 "$farm/healthz" >/dev/null; then say "raea-farm answers at $farm"; else say "raea-farm doesn't answer"; ok=1; fi
  return $ok
}

if [ "${1:-}" = check ]; then
  check
  exit $?
fi

# the secret: the farm's token, kept beside its URL (or, before it was kept there, the one this machine already sends to
# this workspace's farm), new only at the first run or with rotate, never printed
T=""
if [ "${1:-}" != rotate ] && [ -f "$URLS" ]; then
  T=$(sed -n 's/^RAEA_FARM_TOKEN=//p' "$URLS" | tail -1)
  was=$(sed -n 's/^RAEA_FARM_URL=//p' "$URLS" | tail -1)
  if [ -z "$T" ] && [ -n "$was" ] && grep -qxF "RAEA_CLOUD_GPU_URL=$was" "$CONF/farm.env" 2>/dev/null; then
    T=$(sed -n 's/^RAEA_CLOUD_GPU_TOKEN=//p' "$CONF/farm.env" | tail -1)
  fi
fi
[ -n "$T" ] || { T=$(openssl rand -hex 32); say "a new farm token"; }
(umask 077 && echo "RAEA_CLOUD_TOKEN=$T" >"$tmp/farm.env")
modal secret create --force raea-farm --from-dotenv "$tmp/farm.env" >/dev/null
keep "$URLS" RAEA_FARM_TOKEN "$T"
say "secret raea-farm set"

# raea's models (once: models.sh uploads them again on its own), and the head generator's weights (fetched inside Modal)
if modal volume ls raea-models /raea 2>/dev/null | grep -q .; then say "raea-models already holds raea's models"; else "$ROOT/zoo/modal/models.sh"; fi
RAEA_WEIGHTS_VOLUME=raea-headgen-weights modal run "$ROOT/zoo/modal/weights.py" --repo VAST-AI/TripoSG --dest TripoSG 2>&1 | grep --line-buffered -E "^weights:|rror"

# the app
farm=$(deploy deploy/modal/farm.py)
keep "$URLS" RAEA_FARM_URL "$farm"
say "deployed: $farm"

check || { say "the farm doesn't answer, so this machine still points at the old one"; exit 1; }
keep "$CONF/farm.env" RAEA_CLOUD_GPU_URL "$farm"
keep "$CONF/farm.env" RAEA_CLOUD_GPU_TOKEN "$T"
say "this machine now renders on $farm"
