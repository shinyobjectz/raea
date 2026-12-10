#!/bin/bash
# The speed bench on the cloud farm (plan's engine lane, E0 and E6): each of the speed bench's compositions
# (tools/bench/p26-baseline/manifest.jsonl, as tools/bench/speed/run.sh reads it) of at most MAX_FRAMES frames, rendered
# whole on the live farm with its kept runs off, timed by sdk/cloud/bench/job.ts. Run once before an engine change
# reaches the farm and once after, then compare the two folders:
#
#   tools/bench/cloud/run.sh OUT_DIR          (MAX_FRAMES=600, GPUS=1, ONLY=a grep -E pattern)
#   tools/bench/cloud/run.sh --compare BEFORE_DIR AFTER_DIR
#
# The farm is the one ~/.config/raea-cloud/farm.env names (RAEA_CLOUD_GPU_URL and RAEA_CLOUD_GPU_TOKEN, or set them).
# Each composition's folder is sent as the job's project, so one that imports from outside its folder fails on the farm
# and is listed as failed in both runs. OUT_DIR/NAME.json is job.ts's reading of each job (frames, frame_ms, wall,
# billed_usd), and NAME.log its output.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)

if [ "${1:-}" = "--compare" ]; then
  [ -d "${2:-}" ] && [ -d "${3:-}" ] || { echo "usage: $0 --compare BEFORE_DIR AFTER_DIR" >&2; exit 2; }
  exec python3 - "$2" "$3" <<'PY'
import json, os, statistics, sys
a, b = sys.argv[1], sys.argv[2]
def load(d):
    out = {}
    for f in os.listdir(d):
        if f.endswith(".json"):
            try: out[f[:-5]] = json.load(open(os.path.join(d, f)))
            except Exception: pass
    return out
A, B = load(a), load(b)
# wall: the submit to the video here, what a person waits for; keys_s: the farm reading every frame's key (raea's JS on
# a CPU); frame_ms: a GPU run's time a frame (3D pieces only: 2D runs on CPU containers, which don't report it)
rows, speed = [], {"wall": [], "keys_s": [], "frame_ms": []}
for k in sorted(set(A) & set(B)):
    x, y = A[k], B[k]
    ok = x.get("exit") == 0 and y.get("exit") == 0
    if ok:
        for m in speed:
            if x.get(m) and y.get(m):
                speed[m].append(x[m] / y[m])
    rows.append((k, x.get("wall"), y.get("wall"), x.get("keys_s"), y.get("keys_s"), "" if ok else "failed"))
print(f"{'composition':44} {'wall before':>11} {'after':>7} {'keys before':>11} {'after':>7}")
for k, wa, wb, ka, kb, note in rows:
    print(f"{k[:44]:44} {wa or '-':>11} {wb or '-':>7} {ka or '-':>11} {kb or '-':>7} {note}")
for m, r in speed.items():
    if r:
        print(f"{m}: {statistics.median(r):.2f}x as fast at the median over {len(r)} compositions (range {min(r):.2f}x to {max(r):.2f}x)")
PY
fi

OUT=${1:?usage: $0 OUT_DIR | --compare BEFORE_DIR AFTER_DIR}
mkdir -p "$OUT"
if [ -z "${RAEA_CLOUD_GPU_URL:-}" ] && [ -f "$HOME/.config/raea-cloud/farm.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.config/raea-cloud/farm.env"
  set +a
fi
[ -n "${RAEA_CLOUD_GPU_URL:-}" ] && [ -n "${RAEA_CLOUD_GPU_TOKEN:-}" ] || { echo "cloud bench: no farm (RAEA_CLOUD_GPU_URL and RAEA_CLOUD_GPU_TOKEN)" >&2; exit 2; }
MAX=${MAX_FRAMES:-600}
# a name no earlier render used, so the farm's kept runs (keyed by the job's arguments) can't answer for it either
NONCE=$(date +%s)
n=0 failed=0
while read -r frames rel; do
  [ -n "${ONLY:-}" ] && ! grep -qE "$ONLY" <<< "$rel" && continue
  name=$(tr '/' '_' <<< "${rel%.*}")
  dir=$ROOT/$(dirname "$rel")
  echo "cloud bench: $rel ($frames frames)"
  node "$ROOT/sdk/cloud/bench/job.ts" "$dir" "$OUT/$name.json" --gpus "${GPUS:-1}" --kept 0 -- \
    render "$(basename "$rel")" -o "out/bench-$NONCE.mp4" > "$OUT/$name.log" 2>&1 || failed=$((failed + 1))
  n=$((n + 1))
done < <(jq -r 'select(.binary | test("bevy-plugins|bin-avian") | not) | "\(.frames) \(.composition)"' "$ROOT/tools/bench/p26-baseline/manifest.jsonl" \
  | awk -v max="$MAX" '!seen[$2]++ && $1 <= max')
echo "cloud bench: $n compositions, $failed failed; results in $OUT"
