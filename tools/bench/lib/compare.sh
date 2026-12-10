# shellcheck shell=sh disable=SC3043  # local: every shell that sources this has it
# The bench checks' frame comparison, sourced by every script that scores two frames by SSIM so that all of them
# measure the same thing. POSIX sh: sh, bash and zsh scripts source it alike.
#
#   . "$ROOT/tools/bench/lib/compare.sh"
#   s=$(ssim A B [FILTER_A [FILTER_B]])
#
# ssim prints ffmpeg's SSIM of two images, both read as 8-bit RGB (an alpha channel is dropped, not blended): the
# "All" value to six decimals, 1.000000 for identical pixels. FILTER_A is an ffmpeg filter chain applied to A before
# the conversion (crop=400:120:40:30), FILTER_B the same for B (default: FILTER_A). It prints nothing when ffmpeg
# can't compare them (a file missing or unreadable, or the two sizes differ), so a caller's ${s:-none} or ${s:-0}
# says which.
#
# What the number can and can't see. The same binary rendering a frame twice repeats at 0.99998 or more
# (tools/bench/p26-baseline), and a deband dither keyed to screen position, 2/255 at most, keeps 0.999 (sdk/raea/bench/bevy/
# view). But whole-frame SSIM forgives a small subject and a small slip: a sequence's frame 28 against frame 29 alone
# scored 0.986 (docs/stage-guards.feature SG0), a cut glyph 0.9996, a sprite on the wrong cell 0.989 (tools/
# bevy-parity). A bar under 0.999 passes a one-frame slip; a check that must catch a small subject measures it apart
# (a crop, a tile, a box).
ssim() {
  local fa fb
  fa=${3:+$3,}
  fb=${4:-${3:-}}
  fb=${fb:+$fb,}
  ffmpeg -nostdin -hide_banner -nostats -i "$1" -i "$2" -lavfi "[0:v]${fa}format=rgb24[a];[1:v]${fb}format=rgb24[b];[a][b]ssim" \
    -f null - 2>&1 | grep -o 'All:[0-9.]*' | tail -1 | cut -d: -f2
}
