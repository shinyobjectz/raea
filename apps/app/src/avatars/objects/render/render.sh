#!/usr/bin/env bash
# Renders raea's agent objects (objects.tsx) and packs them for the app: every shape in every material, TURN steps of
# the studio's light round each, rendered with a transparent ground at SIDE px, drawn down by half (so their edges are
# smooth) and laid side by side in one WebP strip per object, ../sprites/CELL/SHAPE-MATERIAL.webp. Run it after changing the
# scene; the app reads the strips as they are (objects/sprites.ts). Needs raea and ImageMagick (and cwebp).
set -euo pipefail
cd "$(dirname "$0")"
OUT=../sprites
TMP=$(mktemp -d)
trap 'rm -rf "${TMP:?}"' EXIT
SHAPES=(orb block pill donut drop)
MATERIALS=(chrome glass brushed clay iridescent ceramic rubber gold obsidian jade copper candy velvet pearl marble wood)
TURN=12
QUALITY=${QUALITY:-80}
# each strip twice: 192 px a step for faces from 48 px (96 px on a 2x screen, one to one), 80 px for smaller ones, so
# neither is drawn down much (the window samples a picture without mipmaps)
CELLS=(192 80)
[ -f media/studio.hdr ] || bash studio.sh
RAEA_AUDIO_MUTE=1 raea render objects.tsx --alpha -o "$TMP/frames"
for cell in "${CELLS[@]}"; do mkdir -p "$OUT/$cell"; done
i=0
for s in "${SHAPES[@]}"; do
  for m in "${MATERIALS[@]}"; do
    files=()
    for ((k = 0; k < TURN; k++)); do files+=("$(printf '%s/frames/frame-%05d.png' "$TMP" $((i * TURN + k)))"); done
    for cell in "${CELLS[@]}"; do
      magick "${files[@]}" -filter Lanczos -resize "${cell}x${cell}" +append "$TMP/strip.png"
      cwebp -quiet -q "$QUALITY" -alpha_q 90 -m 6 "$TMP/strip.png" -o "$OUT/$cell/$s-$m.webp"
    done
    i=$((i + 1))
  done
done
du -ch "$OUT"/*/*.webp | tail -1
