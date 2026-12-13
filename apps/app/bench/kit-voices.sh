#!/usr/bin/env bash
# The kit's voices bounced one after another by raea, then each one's peak (docs/hardware.feature HW1b: the loudest at
# least 18 dB under full scale). raea's bundler reads the SDK only in a project's own files, so the voices module is
# copied beside the audition composition in a temp folder. Usage: bench/kit-voices.sh [OUT.wav]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
out="${1:-$work/kit.wav}"
cp "$here/src/hardware/voices.ts" "$work/voices.ts"
cat >"$work/kit.tsx" <<'TSX'
import { AbsoluteFill, Composition, registerRoot } from "raea";
import { VOICES } from "./voices";

const order = Object.keys(VOICES) as (keyof typeof VOICES)[];
const GAP = 0.6;
order.forEach((v, i) => VOICES[v](0.5 + i * GAP));

registerRoot(() => <Composition id="kit" width={320} height={180} fps={30} durationInFrames={Math.ceil((1 + order.length * GAP) * 30)} component={() => <AbsoluteFill style={{ background: "#000" }} />} />);
TSX
(cd "$work" && raea render kit.tsx -o "$out")
i=0
worst=-200
for v in $(sed -n 's/^  \([a-zA-Z]*\): (t) =>.*/\1/p' "$here/src/hardware/voices.ts"); do
  start=$(awk -v i="$i" 'BEGIN { printf "%.2f", 0.48 + i * 0.6 }')
  peak=$(ffmpeg -hide_banner -nostats -ss "$start" -t 0.55 -i "$out" -af astats=metadata=0 -f null - 2>&1 | awk '/Peak level dB/ { p = $NF } END { print p }')
  printf '%-10s peak %7.1f dB\n' "$v" "$peak"
  worst=$(awk -v a="$worst" -v b="$peak" 'BEGIN { print (b > a ? b : a) }')
  i=$((i + 1))
done
if awk -v w="$worst" 'BEGIN { exit !(w <= -18) }'; then echo "loudest $worst dB: under -18 dB (HW1b)"; else echo "loudest $worst dB: over -18 dB (HW1b fails)"; exit 1; fi
