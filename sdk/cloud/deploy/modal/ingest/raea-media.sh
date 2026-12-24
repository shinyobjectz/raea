#!/bin/bash
# The four `raea media` verbs the indexer runs (apps/app host/media.ts, index-file.ts), answered with ffmpeg inside the
# cloud indexer's image (the Dockerfile sets RAEA_BIN to this). raea's Linux build reads only what raea-media decodes
# natively, which refuses common H.264 with B-frames (11-04, canary.2: "use an edit mezzanine"); until it decodes
# them this stands in, on raea's own servers only, never shipped. Same output as the Mac's verbs; nothing else.
#   raea-media.sh media probe FILE | still FILE --at S -o OUT | audio FILE --rate R --mono -o - | cuts FILE [--threshold T]
set -euo pipefail
[ "${1:-}" = media ] || { echo "raea-media.sh: only media verbs" >&2; exit 2; }
verb=${2:-}; file=${3:-}; shift 3 || true
arg() { local k=$1; shift; while [ $# -gt 0 ]; do [ "$1" = "$k" ] && { echo "$2"; return; }; shift; done; }

case "$verb" in
probe)
  ffprobe -v error -show_entries format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels -of json "$file" |
    FILE="$file" BYTES=$(stat -c %s "$file") node -e '
let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => {
  const p = JSON.parse(t), s = p.streams ?? [], d = Number(p.format?.duration ?? 0)
  const v = s.find((x) => x.codec_type === "video"), a = s.find((x) => x.codec_type === "audio")
  const o = { file: process.env.FILE, bytes: Number(process.env.BYTES), duration: +d.toFixed(3) }
  if (v && ["mjpeg", "png", "webp", "bmp", "tiff", "gif"].includes(v.codec_name) && !(d > 0)) Object.assign(o, { kind: "image", duration: 0, image: { width: v.width, height: v.height } })
  else if (v) {
    const [n, m] = (v.r_frame_rate ?? "0/1").split("/").map(Number)
    Object.assign(o, { kind: "video", video: { codec: v.codec_name, width: v.width, height: v.height, fps: +(n / (m || 1)).toFixed(3), frame_rate: v.r_frame_rate, duration: +d.toFixed(3) } })
  } else o.kind = "audio"
  if (a) o.audio = { rate: Number(a.sample_rate ?? 0), channels: Number(a.channels ?? 0), duration: +d.toFixed(3) }
  console.log(JSON.stringify(o))
})'
  ;;
still)
  # 1080 lines at most: the model reads far fewer, and a 4K frame's PNG took longer to read than to embed. On twelve 4K
  # shots every first label was the same, the vectors 0.995 alike (2026-12-24)
  ffmpeg -v error -y -ss "$(arg --at "$@")" -i "$file" -frames:v 1 -vf "scale='if(gt(iw,ih),-2,min(1080,iw))':'if(gt(iw,ih),min(1080,ih),-2)'" "$(arg -o "$@")"
  ;;
audio)
  out=$(arg -o "$@"); rate=$(arg --rate "$@"); rate=${rate:-16000}
  ac=(); for x in "$@"; do [ "$x" = --mono ] && ac=(-ac 1); done
  if [ "$out" = - ]; then ffmpeg -v error -i "$file" -vn "${ac[@]}" -ar "$rate" -f f32le -; else ffmpeg -v error -y -i "$file" -vn "${ac[@]}" -ar "$rate" "$out"; fi
  ;;
cuts)
  t=$(arg --threshold "$@"); t=${t:-0.08}
  ffmpeg -v info -i "$file" -an -vf "select='gt(scene,$t)',showinfo" -f null - 2>&1 |
    { grep -o 'pts_time:[0-9.]*' || true; } | cut -d: -f2 |
    FILE="$file" T="$t" node -e 'let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => console.log(JSON.stringify({ file: process.env.FILE, threshold: Number(process.env.T), cuts: t.split("\n").filter(Boolean).map((l) => ({ at: +Number(l).toFixed(3) })) })))'
  ;;
*) echo "raea-media.sh: no media $verb here" >&2; exit 2 ;;
esac
