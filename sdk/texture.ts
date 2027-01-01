// A small, optional timbre model for sustained sounds. The analysis and synthesis
// filters agree on frequencies. No recording or original timeline goes in a texture.
import { RATE } from "./edit/cut.ts";

/** Relative power by band, typical activity and counts of transitions between colours. */
export type Texture = { bands: number[][]; activity: number[]; next: number[][] };

const filters = Array.from({ length: 14 }, (_, i) => {
  const w = (2 * Math.PI * 100 * 2 ** (i / 2)) / RATE,
    a = Math.sin(w) / 5,
    b = a / (1 + a);
  return { b, c: (2 * Math.cos(w)) / (1 + a), d: (1 - a) / (1 + a) };
});
const hop = RATE / 50;
function bank() {
  const y1 = new Float64Array(filters.length),
    y2 = new Float64Array(filters.length);
  let x1 = 0,
    x2 = 0;
  return (sample: number, gains: Float64Array, analysis: boolean) => {
    const diff = sample - x2;
    x2 = x1;
    x1 = sample;
    let sum = 0;
    for (let i = 0; i < filters.length; i++) {
      const { b, c, d } = filters[i],
        v = b * diff + c * y1[i] - d * y2[i];
      y2[i] = y1[i];
      y1[i] = v;
      if (analysis) gains[i] += v * v;
      else sum += gains[i] * v;
    }
    return sum;
  };
}

/** Learn up to eight filter shapes from interleaved 48 kHz stereo. */
export function fitTexture(pcm: Float32Array): Texture | undefined {
  const left = bank(),
    right = bank(),
    rows: { energy: number; bands: number[] }[] = [];
  let peak = 0;
  for (let at = 0; at < pcm.length; at += 2 * hop) {
    const power = new Float64Array(filters.length);
    for (let j = at; j + 1 < Math.min(at + 2 * hop, pcm.length); j += 2) {
      left(pcm[j], power, true);
      right(pcm[j + 1], power, true);
    }
    const energy = power.reduce((a, b) => a + b, 0);
    peak = Math.max(energy, peak);
    rows.push({ energy, bands: Array.from(power, (p) => Math.sqrt(p / (energy || 1))) });
  }
  if (!peak) return;
  const active = rows.filter((r) => r.energy > peak * 0.0001);
  // Farthest-first initialisation followed by Lloyd iterations. Treat equally loud
  // frames with different spectra as distinct materials within the same gesture.
  const centers = [active.find((r) => r.energy === peak)!.bands.slice()];
  const labels = new Int32Array(active.length);
  let counts: number[] = [];
  for (let pass = 0; pass < 14; pass++) {
    let worst = 0,
      far = 0;
    const sums = centers.map((c) => c.map(() => 0));
    counts = centers.map(() => 0);
    for (const [j, { bands }] of active.entries()) {
      let best = Infinity;
      for (const [k, center] of centers.entries()) {
        let dist = 0;
        for (let i = 0; i < center.length; i++) dist += (bands[i] - center[i]) ** 2;
        if (dist < best) {
          best = dist;
          labels[j] = k;
        }
      }
      if (best > worst) {
        worst = best;
        far = j;
      }
      const at = labels[j];
      counts[at]++;
      for (let i = 0; i < bands.length; i++) sums[at][i] += bands[i];
    }
    if (centers.length < 8 && worst > 0.001 && pass < 7) centers.push(active[far].bands.slice());
    else if (pass < 13)
      for (const [j, sum] of sums.entries()) {
        if (counts[j]) centers[j] = sum.map((v) => v / counts[j]);
      }
  }
  const next = centers.map(() => centers.map(() => 0)),
    activity = centers.map(() => 0);
  for (const [i, k] of labels.entries()) {
    if (i) next[labels[i - 1]][k]++;
    activity[k] += Math.sqrt(active[i].energy / peak);
  }
  return {
    bands: centers.map((c) => c.map((v) => Math.round(v * 255))),
    activity: activity.map((v, i) => Math.round((v * 255) / (counts[i] || 1))),
    next,
  };
}

/** A new path through the learned colours. The caller supplies the actual motion. */
export function textureVoice(model: Texture, rng: () => number) {
  const filter = bank(),
    shapes = model.bands.map((row) =>
      filters.map(({ b }, i) => (row[i] ?? 0) / 255 / Math.sqrt(b)),
    ),
    gains = new Float64Array(shapes[0]),
    weights = new Float64Array(shapes.length);
  let state = 0,
    remaining = 0;
  return (noise: number, motion: number) => {
    if (remaining-- <= 0) {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) {
        const diff = motion - model.activity[i] / 255;
        sum += weights[i] = (0.5 + model.next[state][i]) / (0.05 + diff * diff);
      }
      let pick = rng() * sum;
      state = 0;
      while (state < weights.length - 1 && (pick -= weights[state]) > 0) state++;
      remaining = hop - 1;
    }
    const target = shapes[state];
    for (let i = 0; i < gains.length; i++) gains[i] += 0.0015 * (target[i] - gains[i]);
    return filter(noise, gains, false);
  };
}
