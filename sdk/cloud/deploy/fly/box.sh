#!/bin/bash
# raea cloud's agent boxes as Fly Machines (they were Sprites, which ran at most 10 at once and read their disk in about
# 26 ms a read). Each box is a Fly app of its own (raea-box-2 is the box raea-2) with one
# Machine of the box image (Dockerfile here) and one volume for its home folder: the agents' sign-ins, the box's
# settings (~/.raea-cloud.env) and ~/work. The Machine stops itself when the box is idle (server/idle.ts) and Fly's
# proxy starts it at the next request, so it bills while it works. From sdk/cloud:
#
#   deploy/fly/box.sh image             the box image built and pushed from one commit of main: sdk/cloud's server from
#                                       this tree (RAEA_CLOUD_REF: from raea's repo at that commit) and raea itself from
#                                       that commit's main build (.github/workflows/main.yml's artifact, or RAEA_BUILD=
#                                       its tar.gz). RAEA_VERSION=V instead takes release V's raea, as images did before
#                                       12-10. Prints the image, kept in ~/.config/raea-cloud/fly-image
#   deploy/fly/box.sh up NAME           the box made or brought onto the last image built: its app, addresses, volume,
#                                       settings (the farm's rewritten from farm.env each time) and Machine, then its
#                                       health
#   deploy/fly/box.sh register NAME     the box into raea cloud's list at its Fly address (POST /v1/admin/boxes)
#   deploy/fly/box.sh status NAME       its address, Machine and health
#   deploy/fly/box.sh token NAME        its RAEA_CLOUD_TOKEN
#   deploy/fly/box.sh list              raea cloud's boxes in order, each one's health and build
#   deploy/fly/box.sh latest [VERSION]  the image built for a release and every Fly box in raea cloud's list put on it
#   deploy/fly/box.sh key NAME          a raea agent key (raea_ak_...) from stdin, or the clipboard, onto the box
#   deploy/fly/box.sh sh NAME [CMD]     a shell on the box (as root), or CMD there
#
# The org is raea's, written once in ~/.config/raea-cloud/fly.env (RAEA_FLY_ORG=raea), never another business's. Each
# box's settings are kept on this Mac too, in ~/.config/raea-cloud/boxes/NAME.env (mode 600), and go to the box as Fly
# secrets; the farm's come from ~/.config/raea-cloud/farm.env.
set -euo pipefail
REPO=shinyobjectz/raea
HERE=$(cd "$(dirname "$0")/../.." && pwd)
CONF=$HOME/.config/raea-cloud
FLY_CONF=${RAEA_FLY_ENV:-$CONF/fly.env}
ORG=$([ -f "$FLY_CONF" ] && sed -n 's/^RAEA_FLY_ORG=//p' "$FLY_CONF" | tail -1 || true)
[ -n "$ORG" ] || { echo "fly box: write RAEA_FLY_ORG=<the Fly org raea owns> in $FLY_CONF (fly orgs list)"; exit 2; }
# Content Jet's org and any other business's: never (private/cloud/sprites-denied.txt lists them for Sprites too)
DENIED=$(git -C "$HERE" rev-parse --show-toplevel 2> /dev/null)/private/cloud/sprites-denied.txt
if { [ -f "$DENIED" ] && grep -qxF "$ORG" "$DENIED"; } || [ "$ORG" = kamal-hafid ]; then
  echo "fly box: $ORG belongs to another business; raea's boxes go in an org raea owns"; exit 2
fi
REGION=${RAEA_FLY_REGION:-iad}
SIZE=${RAEA_BOX_SIZE:-performance-8x}
VOLUME_GB=${RAEA_BOX_DISK_GB:-100}
IMAGE_APP=raea-box-image
FARM=${RAEA_FARM_ENV:-$CONF/farm.env}
newest() { gh release view -R "$REPO" --json tagName -q .tagName 2> /dev/null | sed 's/^v//'; }
NAME=${2:-}
app() { echo "raea-box-${1#raea-}"; }
url() { echo "https://$(app "$1").fly.dev"; }
envfile() { echo "$CONF/boxes/$1.env"; }
need_name() { [ -n "$NAME" ] || { echo "fly box: name the box (raea-2)"; exit 2; }; }
# raea cloud's admin API and its staff key: RAEA_CLOUD_ADMIN_KEY, else the Mac's keychain (raea-cloud-prod-staff-key)
staff() {
  api=${RAEA_CLOUD_API:-https://api.raea.cloud}
  key=${RAEA_CLOUD_ADMIN_KEY:-$(security find-generic-password -s raea-cloud-prod-staff-key -w 2> /dev/null || true)}
  [ -n "$key" ] || { echo "fly box: no staff key (RAEA_CLOUD_ADMIN_KEY, or raea-cloud-prod-staff-key in the keychain)"; exit 2; }
}
# whether the org has an app by this name (fly apps list --json: its table draws borders round each name)
has_app() { fly apps list --org "$ORG" --json 2> /dev/null | python3 -c 'import json,sys; sys.exit(0 if any(a.get("Name") == sys.argv[1] for a in json.load(sys.stdin)) else 1)' "$1"; }
machine() { fly machines list -a "$(app "$1")" --json 2> /dev/null | python3 -c 'import json,sys
m=[x for x in json.load(sys.stdin) if x.get("state")!="destroyed"]
print(m[0]["id"] if m else "")'; }
healthy() {
  local u t
  u=$(url "$1") t=$(sed -n 's/^RAEA_CLOUD_TOKEN=//p' "$(envfile "$1")")
  for _ in $(seq 1 60); do
    curl -fsS -m 20 -H "authorization: Bearer $t" "$u/v1/health" 2> /dev/null && return 0
    sleep 5
  done
  return 1
}

case "${1:-}" in
image)
  src=$HERE
  if [ -n "${RAEA_CLOUD_REF:-}" ]; then
    # sdk/cloud at that commit of raea's repo, as a release's boxes take it
    src=$(mktemp -d)
    git -C "$src" init -q && git -C "$src" sparse-checkout set sdk/cloud
    git -C "$src" fetch -q --depth 1 --filter=blob:none "https://github.com/$REPO" "$RAEA_CLOUD_REF" && git -C "$src" checkout -q FETCH_HEAD
    commit=$(git -C "$src" rev-parse HEAD) src=$src/sdk/cloud dirty=false
  else
    commit=$(git -C "$HERE" rev-parse HEAD)
    dirty=$([ -n "$(git -C "$HERE" status --porcelain -- .)" ] && echo true || echo false)
  fi
  # raea for the image: the commit's main build, unless a release is named
  rm -f "${src:?}"/build/raea-*
  if [ -n "${RAEA_VERSION:-}" ]; then
    version=$RAEA_VERSION
  else
    if [ -n "${RAEA_BUILD:-}" ]; then
      cp "$RAEA_BUILD" "$RAEA_BUILD.sha256" "$src/build/"
    else
      run=$(gh run list -R "$REPO" -w main.yml --commit "$commit" --status success --json databaseId -q '.[0].databaseId')
      [ -n "$run" ] || { echo "fly box: no main build of $commit (.github/workflows/main.yml builds each commit on main; RAEA_VERSION=V takes a release)"; exit 2; }
      gh run download -R "$REPO" "$run" -n raea-linux -D "$src/build" >&2
    fi
    f=$(cd "$src/build" && ls raea-*-linux-x86_64.tar.gz) && version=${f#raea-} && version=${version%-linux-x86_64.tar.gz}
  fi
  has_app "$IMAGE_APP" || fly apps create "$IMAGE_APP" --org "$ORG" > /dev/null
  # (|| true: on a clean tree the test fails, and set -e ended the script there with nothing said)
  label=v$version-${commit:0:10}$([ "$dirty" = true ] && echo "-dirty-$(date +%s)" || true)
  (cd "$src" && fly deploy --build-only --push -a "$IMAGE_APP" -c deploy/fly/image.toml --dockerfile deploy/fly/Dockerfile \
    --image-label "$label" --build-arg RAEA_VERSION="$version" --build-arg COMMIT="$commit" --build-arg DIRTY="$dirty" .) >&2
  rm -f "${src:?}"/build/raea-*
  echo "registry.fly.io/$IMAGE_APP:$label" | tee "$CONF/fly-image"
  ;;
up)
  need_name
  image=${RAEA_BOX_IMAGE:-$(cat "$CONF/fly-image" 2> /dev/null || true)}
  [ -n "$image" ] || { echo "fly box: no image built yet (deploy/fly/box.sh image)"; exit 2; }
  a=$(app "$NAME") f=$(envfile "$NAME")
  mkdir -p "$CONF/boxes" && chmod 700 "$CONF/boxes"
  grep -q '^RAEA_CLOUD_GPU_TOKEN=' "$FARM" 2> /dev/null || { echo "fly box: $FARM names no farm (RAEA_CLOUD_GPU_URL, RAEA_CLOUD_GPU_TOKEN)"; exit 2; }
  if [ ! -s "$f" ]; then
    # a new box: its own token
    (umask 077; { echo "RAEA_CLOUD_TOKEN=$(openssl rand -hex 32)"; echo "RAEA_API=https://api.raea.cloud"; } > "$f")
    echo "fly box: $NAME is new: settings in $f (its agent key: deploy/fly/box.sh key $NAME)"
  fi
  # the farm's settings, rewritten from farm.env on every up: a farm made again (workspace.sh rotate) reaches every
  # box, never only the new ones
  farm_was=$(grep '^RAEA_CLOUD_GPU_' "$f" || true)
  (umask 077; { grep -v '^RAEA_CLOUD_GPU_' "$f" || true; grep '^RAEA_CLOUD_GPU_' "$FARM"; } > "$f.new" && mv "$f.new" "$f")
  [ "$farm_was" = "$(grep '^RAEA_CLOUD_GPU_' "$f")" ] && farm_new=0 || farm_new=1
  has_app "$a" || fly apps create "$a" --org "$ORG" > /dev/null
  fly ips list -a "$a" 2> /dev/null | grep -q 'v6' || {
    fly ips allocate-v4 --shared -a "$a" > /dev/null
    fly ips allocate-v6 -a "$a" > /dev/null
  }
  # the box's settings as Fly secrets, from the file (never on a command line)
  fly secrets import --stage -a "$a" < "$f" > /dev/null
  fly volumes list -a "$a" --json 2> /dev/null | python3 -c 'import json,sys; sys.exit(0 if any(v.get("name") == "home" and v.get("state") != "destroyed" for v in json.load(sys.stdin)) else 1)' || fly volumes create home --size "$VOLUME_GB" --region "$REGION" -a "$a" -y > /dev/null
  id=$(machine "$NAME")
  if [ -z "$id" ]; then
    fly machine run "$image" -a "$a" -r "$REGION" --vm-size "$SIZE" -v home:/home/raea -n box \
      -p 443:8080/tcp:tls:http -p 80:8080/tcp:http --autostart --autostop=off --restart on-failure --detach > /dev/null
    # a Machine made by run takes the app's secrets as it's made; from then on the box reads its settings from
    # ~/.raea-cloud.env on its volume (start.sh)
    fly secrets deploy -a "$a" > /dev/null 2>&1 || true
  elif [ "$(fly machines list -a "$a" --json 2> /dev/null | python3 -c 'import json, sys; print(json.load(sys.stdin)[0]["config"]["image"].split("@")[0])')" != "${image%@*}" ]; then
    # a new image: the Machine made again from it (it restarts; its volume stays). Only then: a restart cut off a
    # home's upload that had started after the health check passed on the instance before it (12-03, raea-3, 5, 11)
    fly machine update "$id" -a "$a" --image "$image" --vm-size "$SIZE" --autostart --autostop=off --restart on-failure -y > /dev/null
    fly machine wait "$id" -a "$a" --state started --wait-timeout 120 > /dev/null 2>&1 || true
  fi
  # a running box takes changed farm settings only from its secrets (start.sh reads them before its disk's copy):
  # applied, which restarts the Machine once, and only when they changed
  if [ -n "$id" ] && [ "$farm_new" = 1 ]; then
    fly secrets deploy -a "$a" > /dev/null || { echo "fly box: $NAME's new farm settings didn't deploy"; exit 1; }
    echo "fly box: $NAME now renders on $(sed -n 's/^RAEA_CLOUD_GPU_URL=//p' "$f")"
  fi
  healthy "$NAME" > /dev/null || { echo "fly box: $NAME didn't answer at $(url "$NAME")"; exit 1; }
  "$0" status "$NAME"
  ;;
register)
  need_name
  staff
  tok=$(sed -n 's/^RAEA_CLOUD_TOKEN=//p' "$(envfile "$NAME")")
  body=$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "url": sys.argv[2], "token": sys.argv[3], "first": sys.argv[4] == "1"}))' "$NAME" "$(url "$NAME")" "$tok" "${RAEA_BOX_FIRST:-0}")
  curl -fsS -X POST -H "authorization: Bearer $key" -H 'content-type: application/json' --data-binary @- "$api/v1/admin/boxes" <<< "$body" > /dev/null || { echo "fly box: raea cloud refused $NAME"; exit 1; }
  echo "fly box: $NAME is listed in raea cloud at $(url "$NAME")"
  ;;
status)
  need_name
  echo "$(url "$NAME")  machine $(machine "$NAME")"
  t=$(sed -n 's/^RAEA_CLOUD_TOKEN=//p' "$(envfile "$NAME")")
  curl -fsS -m 60 -H "authorization: Bearer $t" "$(url "$NAME")/v1/health" | head -c 600
  echo
  ;;
token) need_name; sed -n 's/^RAEA_CLOUD_TOKEN=//p' "$(envfile "$NAME")" ;;
list)
  staff
  curl -fsS -H "authorization: Bearer $key" "$api/v1/admin/boxes" | python3 -c '
import json, sys
for b in json.load(sys.stdin)["data"]:
    bd = b.get("build") or {}
    print(("* " if b["runs_work"] else "  ") + b["name"].ljust(10), b["note"].ljust(22), "build", bd.get("build", "?"), "commit", str(bd.get("commit", "?"))[:10], "dirty" if bd.get("dirty") else "", "raea", bd.get("raea", "?"))'
  ;;
latest)
  version=${2:-$(newest)}
  [ -n "$version" ] || { echo "fly box: couldn't read raea's newest release (gh signed in?)"; exit 2; }
  linux=raea-$version-linux-x86_64.tar.gz
  gh release view "v$version" -R "$REPO" --json assets -q '.assets[].name' 2> /dev/null | grep -qx "$linux" || { echo "fly box: v$version has no $linux yet: no box changed"; exit 1; }
  ref=$(gh api "repos/$REPO/commits/v$version" -q .sha) || { echo "fly box: couldn't read v$version's commit"; exit 1; }
  RAEA_VERSION=$version RAEA_CLOUD_REF=$ref "$0" image > /dev/null
  names=$("$0" list | sed 's/^[* ] *//' | awk '{print $1}' | grep '^raea-' || true)
  failed=""
  for b in $names; do
    [ -s "$(envfile "$b")" ] || { echo "fly box: $b isn't a Fly box here (no $(envfile "$b")): passed over"; continue; }
    echo "fly box: $b onto raea $version (${ref:0:10})"
    "$0" up "$b" > /dev/null || failed+=" $b"
  done
  [ -z "$failed" ] || { echo "fly box: not on $version:$failed"; exit 1; }
  echo "fly box: every Fly box is on raea $version"
  ;;
key)
  need_name
  if [ -t 0 ]; then k=$(pbpaste); else k=$(cat); fi
  k=$(printf %s "$k" | tr -d '[:space:]')
  case "$k" in raea_ak_*) ;; *) echo "fly box: that isn't a raea agent key (raea_ak_...)"; exit 2 ;; esac
  f=$(envfile "$NAME")
  # the key the box already has changes nothing (no restart); the settings file is written once Fly has the key, so a
  # failed import is tried again on the next run
  [ "$(sed -n 's/^RAEA_AGENT_KEY=//p' "$f" | tail -1)" = "$k" ] && { echo "fly box: $NAME already has that agent key"; exit 0; }
  printf 'RAEA_AGENT_KEY=%s\n' "$k" | fly secrets import -a "$(app "$NAME")" > /dev/null || { echo "fly box: $NAME's agent key didn't reach Fly"; exit 1; }
  (umask 077; { grep -v '^RAEA_AGENT_KEY=' "$f" || true; echo "RAEA_AGENT_KEY=$k"; } > "$f.new" && mv "$f.new" "$f")
  echo "fly box: agent key on $NAME, its Machine restarted"
  ;;
sh)
  need_name
  if [ -n "${3:-}" ]; then fly ssh console -a "$(app "$NAME")" -q -C "$3"; else fly ssh console -a "$(app "$NAME")"; fi
  ;;
*)
  sed -n '2,24p' "$0"
  exit 2
  ;;
esac
