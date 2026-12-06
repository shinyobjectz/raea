#!/bin/bash
# raea-game-fetch: a mobile game's Android build onto this box, for taking its assets apart (raea-game-kit).
#   raea-game-fetch GAME [OUT]
# GAME is a package id (com.GybeGames.ColorBlockJam) or a Google Play link (…/details?id=…). OUT defaults to
# games/<package> in the current folder; a build already there is kept. Google Play first, through an anonymous session
# from Aurora's token dispenser (arm64 splits plus asset packs), three tries. APKPure is the fallback only with
# RAEA_GAMES_APKPURE=1: it's a mirror that has shipped modified apps, so its files are for reading assets only. Nothing
# fetched here is ever installed or run.
set -euo pipefail
game="${1:?usage: raea-game-fetch GAME [OUT]  (a package id or a Google Play link)}"
pkg=$(printf '%s' "$game" | sed -nE 's#.*[?&]id=([A-Za-z0-9._]+).*#\1#p')
[ -n "$pkg" ] || pkg="$game"
if ! printf '%s' "$pkg" | grep -qE '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$'; then
  echo "raea-game-fetch: \"$game\" isn't a package id or a Play link. Find the game's Play page (web search \"<name> google play\") and pass its id=…" >&2
  exit 2
fi
out="${2:-games/$pkg}"
if ls "$out"/*.apk > /dev/null 2>&1; then
  echo "have $pkg in $out ($(du -sh "$out" | cut -f1))"
  ls -1 "$out"
  exit 0
fi
parent=$(dirname "$out")
mkdir -p "$parent"
tmp=$(mktemp -d "$parent/.fetch-XXXXXX")
trap 'rm -rf "${tmp:?}"' EXIT

play() {
  local j email auth
  j=$(curl -fsS --max-time 30 -A "com.aurora.store-4.6.1-70" https://auroraoss.com/api/auth) || return 1
  email=$(printf '%s' "$j" | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["email"])') || return 1
  auth=$(printf '%s' "$j" | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(d.get("auth") or d["authToken"])') || return 1
  apkeep -a "$pkg" -d google-play -e "$email" --auth-token "$auth" --accept-tos -o split_apk=true,include_additional_files=true "$tmp" 2>&1 | grep -v '^$' | tail -3
  ls "$tmp/$pkg"/*.apk > /dev/null 2>&1 || ls "$tmp/$pkg".apk > /dev/null 2>&1
}

source=""
for try in 1 2 3; do
  if play; then source="Google Play"; break; fi
  echo "Google Play try $try didn't download $pkg" >&2
  sleep $((try * 5))
done
if [ -z "$source" ] && [ "${RAEA_GAMES_APKPURE:-0}" = 1 ]; then
  apkeep -a "$pkg" -d apk-pure -o acknowledge_dangers=true "$tmp" 2>&1 | tail -2
  ls "$tmp"/* > /dev/null 2>&1 && source="APKPure (a mirror: assets only, never installed or run)"
fi
if [ -z "$source" ]; then
  echo "raea-game-fetch: couldn't download $pkg. It may not be on Google Play in this region, be paid, or be iOS-only. Ask for the build (an .apk, .xapk or .apkm) instead." >&2
  exit 1
fi
# one folder of .apk files, whatever shape the source gave
mkdir -p "$out"
find "$tmp" -type f \( -name '*.apk' -o -name '*.xapk' -o -name '*.apkm' -o -name '*.obb' \) -exec mv {} "$out/" \;
echo "fetched $pkg from $source into $out ($(du -sh "$out" | cut -f1))"
ls -1 "$out"
