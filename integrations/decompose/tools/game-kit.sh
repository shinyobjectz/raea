#!/bin/bash
# raea-game-kit: a mobile game taken apart into a kit an ad can be built from.
#   raea-game-kit GAME [--name NAME] [--textures] [--only TEXT] [--limit N]
# GAME is a package id or Google Play link (fetched with raea-game-fetch), or a build someone handed over: an .apk,
# .xapk, .apkm or a folder of split .apk files. The kit lands in kits/NAME (NAME defaults to the package's last part):
#   kit.json, models/   the game's 3D entities as glb (raea-decompose: Unity, Godot; Unreal needs tools/ue-export, not
#                       on a server)
#   scenes/             the game's scenes rebuilt as it draws them: its levels, characters, props, effects and screens,
#                       each a glb with its hierarchy and clips and a manifest (ID.json: camera, bounds, every node's
#                       path and place, its marked points), listed in kit.json's scenes
#   art/                its 2D art: Unity Sprites (class 213) of 8 KB and up, or a non-Unity build's own image files
#   textures/           with --textures, Unity Texture2Ds of 64 KB and up (backgrounds, atlases)
#   sfx/                its sounds as WAV: Unity AudioClips (class 83), or a non-Unity build's own audio files
#   icon.png            the launcher icon
#   SUMMARY.md          what's in it, biggest pictures first
# A fetched game's build and kit are kept once per box ($RAEA_GAMES_CACHE, default ~/.cache/raea-games) and linked into
# kits/NAME, so the next project for the same game starts at once (a second build of one game waits for the first).
# Encrypted bundles are skipped, never cracked. Nothing from the build is installed or run.
set -euo pipefail
game="" name="" textures=0 only=() limit=()
while [ $# -gt 0 ]; do
  case "$1" in
    --name) name="$2"; shift 2 ;;
    --textures) textures=1; shift ;;
    --only) only=(--only "$2"); shift 2 ;;
    --limit) limit=(--limit "$2"); shift 2 ;;
    -h | --help) sed -n 2,14p "$0"; exit 0 ;;
    *) [ -z "$game" ] && game="$1" || { echo "raea-game-kit: one game at a time ($1?)" >&2; exit 2; }; shift ;;
  esac
done
[ -n "$game" ] || { sed -n 2,4p "$0" >&2; exit 2; }
D=${RAEA_DECOMPOSE:-raea-decompose}
CACHE=${RAEA_GAMES_CACHE:-$HOME/.cache/raea-games}

# the build: a file or folder here, or fetched
if [ -e "$game" ]; then
  src="$game"
  base=$(basename "$game"); base="${base%.*}"
else
  pkg=$(printf '%s' "$game" | sed -nE 's#.*[?&]id=([A-Za-z0-9._]+).*#\1#p'); [ -n "$pkg" ] || pkg="$game"
  src="$CACHE/apks/$pkg"
  raea-game-fetch "$game" "$src"
  base="$pkg"
fi
[ -n "$name" ] || name=$(printf '%s' "${base##*.}" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n_-' '-')
kit="kits/$name"
# a kit made by an older raea-decompose (its kit.json schema below the one this build writes) is remade
schema=$("$D" --schema)
current() { python3 -I -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1])).get("schema", 0) >= int(sys.argv[2]) else 1)' "$1/kit.json" "$schema" 2>/dev/null; }
if [ -s "$kit/SUMMARY.md" ] && current "$kit"; then echo "kit: $kit (made before)"; head -12 "$kit/SUMMARY.md"; exit 0; fi
# a fetched game, whole: the box's shared kit
shared=0
if [ ! -e "$game" ] && [ ${#only[@]} = 0 ] && [ ${#limit[@]} = 0 ] && [ $textures = 0 ]; then
  shared=1
  mkdir -p "$CACHE/kits" kits
  exec 9> "$CACHE/kits/$name.lock"
  flock 9
  if [ -s "$CACHE/kits/$name/SUMMARY.md" ] && current "$CACHE/kits/$name"; then
    ln -sfn "$CACHE/kits/$name" "$kit"
    echo "kit: $kit (made before on this box)"; head -12 "$kit/SUMMARY.md"; exit 0
  fi
  kit="$CACHE/kits/$name"
  rm -rf "${kit:?}"
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/game-kit-XXXXXX")
trap 'rm -rf "${work:?}" "${kit:?}/.work"' EXIT
mkdir -p "$kit" "$work/in"

# the .apk files, and one package raea-decompose reads (splits merge into one tree)
apks=()
if [ -d "$src" ]; then
  while IFS= read -r f; do apks+=("$f"); done < <(find "$src" -maxdepth 1 -type f \( -name '*.apk' -o -name '*.obb' \) | sort)
  [ ${#apks[@]} -gt 0 ] || { echo "raea-game-kit: no .apk files in $src" >&2; exit 2; }
  bundle="$work/$name.xapk"
  python3 -I -c 'import sys, zipfile, os
z = zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_STORED)
for f in sys.argv[2:]: z.write(f, os.path.basename(f))
z.close()' "$bundle" "${apks[@]}"
else
  bundle="$src"
  case "$src" in
    *.xapk | *.apkm | *.zip) mkdir -p "$work/split"; unzip -oq "$src" '*.apk' '*.obb' -d "$work/split" 2>/dev/null || true
      while IFS= read -r f; do apks+=("$f"); done < <(find "$work/split" -type f \( -name '*.apk' -o -name '*.obb' \)) ;;
    *) apks=("$src") ;;
  esac
fi

engine="unknown"
echo "decompose: 3D entities and game data"
if out=$("$D" "$bundle" -o "$kit" --name "$name" "${only[@]}" "${limit[@]}" 2>&1); then
  printf '%s\n' "$out" | tail -8
  engine=$(printf '%s\n' "$out" | sed -nE 's/.*\((Unity [^)]*|Godot[^)]*|Unreal[^)]*)\).*/\1/p' | head -1)
  [ -n "$engine" ] || engine="unknown"
else
  printf '%s\n' "$out" | tail -3
  echo "decompose made no 3D kit (above says why)"
fi

for a in "${apks[@]}"; do unzip -oq "$a" 'assets/*' 'res/*' -d "$work/in" 2>/dev/null || true; done
mkdir -p "$kit/art" "$kit/sfx"
# a Unity build is known by its data folder, whether or not decompose read it
if [[ "$engine" != Unity* ]] && [ -d "$work/in/assets/bin/Data" ]; then engine="Unity (3D not read: see above)"; fi
if [[ "$engine" == Unity* ]] && [ -d "$work/in/assets" ]; then
  echo "unity: sprites and sounds"
  "$D" export "$work/in/assets" "$work/art" --class 213 > "$work/art.log" 2>&1 || true
  "$D" export "$work/in/assets" "$work/sfx" --class 83 --wav > "$work/sfx.log" 2>&1 || true
  [ $textures = 1 ] && { "$D" export "$work/in/assets" "$work/tex" --class 28 > "$work/tex.log" 2>&1 || true; }
fi
# a file under its own name, or with a short hash when two share one
place() {
  local f="$1" dir="$2" b
  b=$(basename "$f")
  [ -e "$dir/$b" ] && b="${b%.*}_$(printf '%s' "$f" | cksum | cut -c1-6).${b##*.}"
  mv "$f" "$dir/$b"
}
[ -d "$work/art" ] && find "$work/art" -type f -name '*.png' -size +8k | while read -r f; do place "$f" "$kit/art"; done
[ -d "$work/sfx" ] && find "$work/sfx" -type f -name '*.wav' | while read -r f; do place "$f" "$kit/sfx"; done
if [ -d "$work/tex" ]; then
  mkdir -p "$kit/textures"
  find "$work/tex" -type f -name '*.png' -size +64k | while read -r f; do place "$f" "$kit/textures"; done
fi
# not Unity (Cocos, native, web): the build's own pictures and sounds
if [ -z "$(ls -A "$kit/art")" ] && [ -d "$work/in/assets" ]; then
  find "$work/in/assets" -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.webp' \) -size +8k | while read -r f; do place "$f" "$kit/art"; done
fi
if [ -z "$(ls -A "$kit/sfx")" ] && [ -d "$work/in/assets" ]; then
  find "$work/in/assets" -type f \( -iname '*.mp3' -o -iname '*.ogg' -o -iname '*.wav' -o -iname '*.m4a' \) -size +1k | while read -r f; do
    if command -v ffmpeg > /dev/null; then
      ffmpeg -v error -y -i "$f" -ac 2 -ar 48000 "$kit/sfx/$(basename "${f%.*}").wav" < /dev/null || place "$f" "$kit/sfx"
    else place "$f" "$kit/sfx"; fi
  done
fi
icon=$(find "$work/in/res" -type f -path '*mipmap*' -iname '*launcher*.png' 2>/dev/null | xargs -r ls -S 2> /dev/null | head -1 || true)
[ -n "$icon" ] && cp "$icon" "$kit/icon.png"

# what's in it
python3 -I - "$kit" "$name" "$base" "$engine" << 'EOF' > "$kit/SUMMARY.md"
import collections, json, os, sys
kit, name, base, engine = sys.argv[1:]
def files(d, ext):
    p = os.path.join(kit, d)
    return sorted(((os.path.getsize(os.path.join(p, f)), f) for f in os.listdir(p) if f.lower().endswith(ext)), reverse=True) if os.path.isdir(p) else []
ents, scenes = [], []
try:
    k = json.load(open(os.path.join(kit, "kit.json")))
    ents, scenes = k.get("entities", []), k.get("scenes", [])
except Exception: pass
art, sfx, tex, models = files("art", ".png"), files("sfx", ".wav"), files("textures", ".png"), files("models", ".glb")
print(f"# {name} kit\n\nFrom: {base}  \nEngine: {engine}\n")
print(f"- 3D entities: {len(ents)} ({', '.join(f'{k} {n}' for k, n in collections.Counter(e.get('kind', '?') for e in ents).most_common())})" if ents else "- 3D entities: none")
print(f"- models/: {len(models)} glb\n- art/: {len(art)} pictures\n- sfx/: {len(sfx)} sounds" + (f"\n- textures/: {len(tex)}" if tex else "") + ("\n- icon.png" if os.path.exists(os.path.join(kit, "icon.png")) else ""))
if scenes:
    print(f"- scenes/: {len(scenes)} ({', '.join(f'{k} {n}' for k, n in collections.Counter(x.get('role', '?') for x in scenes).most_common())}), rebuilt as the game draws them")
    order = ["level", "scene", "character", "prop", "effect", "screen"]
    print("\n## Scenes (scenes/: stage these, never a screenshot)\n")
    for role in sorted({x.get("role", "?") for x in scenes}, key=lambda r: order.index(r) if r in order else 9):
        got = [x for x in scenes if x.get("role") == role]
        got.sort(key=lambda x: -x.get("pictures", 0))
        print(f"### {role} ({len(got)})\n")
        for x in got[:25]:
            cam = x.get("camera") or {}
            view = f"{x.get('view', '?')}{' UI in px' if 'ui' in x.get('tags', []) else ''}, {x.get('pictures', 0)} pictures"
            if cam.get("screen"): view += f", a {cam['screen'][0]:.0f}x{cam['screen'][1]:.0f} screen"
            elif cam: view += ", camera " + (f"ortho height {cam.get('height'):g}" if cam.get("orthographic") else f"fov {cam.get('fov'):g}")
            clips = x.get("animations", [])
            print(f"- {x.get('name')}: {x.get('model')} + {x.get('manifest')} ({view})" + (f"; clips: {', '.join(clips[:8])}{' …' if len(clips) > 8 else ''}" if clips else ""))
        if len(got) > 25: print(f"- … and {len(got) - 25} more in kit.json")
        print()
if ents:
    print("\n## 3D entities by kind\n")
    by = collections.defaultdict(list)
    for e in ents: by[e.get("kind", "?")].append(e.get("name", "?"))
    for k, v in sorted(by.items(), key=lambda kv: -len(kv[1])): print(f"- {k}: {', '.join(v[:12])}{' …' if len(v) > 12 else ''}")
if art:
    print("\n## Biggest pictures (art/)\n")
    for s, f in art[:30]: print(f"- {f} ({s // 1024} KB)")
if sfx:
    print("\n## Sounds (sfx/)\n")
    for s, f in sfx[:40]: print(f"- {f}")
    if len(sfx) > 40: print(f"- … and {len(sfx) - 40} more")
EOF
size=$(du -sh --exclude=.work "$kit" | cut -f1)
if [ $shared = 1 ]; then ln -sfn "$kit" "kits/$name"; kit="kits/$name"; fi
echo "kit: $kit ($size)"
head -12 "$kit/SUMMARY.md"
