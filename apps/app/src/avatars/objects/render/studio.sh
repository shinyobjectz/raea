#!/usr/bin/env bash
# The studio the objects are lit in (objects.tsx's Environment): an equirectangular panorama drawn here, so it's ours
# and small, written as Radiance HDR so its lights can be many times brighter than its walls, as a real studio's are
# (that's what makes chrome read as chrome and gold as gold). A grey room, brighter overhead, with a crisp horizon onto
# a dark floor; a big soft key box front left, a smaller fill box front right, a tall strip light behind for the rim,
# and a soft light overhead. x is the azimuth (0 to 360 degrees), y the elevation (the top row straight up, the middle
# the horizon). Writes media/studio.hdr beside this file.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p media
W=512
H=256
HZ=$((H / 2))
# KEY: how many times brighter than white the light boxes are
KEY=${KEY:-7}
magick \
  \( -size ${W}x${HZ} gradient:'#b4b8c0'-'#5d6169' \) \
  \( -size ${W}x$((H - HZ)) gradient:'#2a2b2f'-'#0d0e10' \) -append -colorspace RGB \
  \( -size ${W}x${H} xc:black \
     -fill white -draw "roundrectangle 150,34 236,100 9,9" \
     -fill '#b8bcc4' -draw "roundrectangle 305,66 360,116 7,7" \
     -fill white -draw "roundrectangle 18,22 34,122 5,5" \
     -fill white -draw "roundrectangle 500,22 512,122 0,0" \
     -fill '#d9dbe0' -draw "ellipse 256,0 260,18 0,360" \
     -set colorspace RGB -blur 0x3 -evaluate multiply "$KEY" \) \
  -evaluate-sequence add media/studio.hdr
echo "media/studio.hdr"
