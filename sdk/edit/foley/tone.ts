// A reference can suggest a different recording of the same action.
// The profile contains no audio and carries no timing or semantic label.
import { fft } from "../fft.ts";
import { RATE } from "../cut.ts";
import type { Palette } from "./choice.ts";

const edges = [95, 220, 400, 700, 1230, 2160, 3800, 6650, 10500];
const size = 2048;
const bin = edges.map((f) => Math.ceil((f * size) / RATE));
const window = Float64Array.from(
  { length: size },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)),
);

function percentile(sorted: number[], p: number) {
  const a = p * (sorted.length - 1),
    i = Math.floor(a);
  return sorted[i] + (a - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i]);
}
export function median(xs: number[]) {
  return percentile(
    xs.sort((a, b) => a - b),
    0.5,
  );
}
const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;

// Median balance in the middle of the level range. Skip the loudest
// transients and digital silence, including any leading or trailing pad.
export function shape(audio: Float32Array) {
  if (!audio.length) return;
  const re = new Float64Array(size),
    im = new Float64Array(size);
  const frames = [];
  for (let i = 0; i + size <= audio.length || i === 0; i += size / 2) {
    let total = 0;
    for (let j = 0; j < size; j++) {
      const v = (audio[i + j] ?? 0) * window[j];
      total += v * v;
      re[j] = v;
    }
    if (!(total > 1e-11)) continue;
    im.fill(0);
    fft(re, im);
    const bands = [];
    for (let k = 0; k < 8; k++) {
      let power = 0;
      for (let j = bin[k]; j < bin[k + 1]; j++) power += re[j] ** 2 + im[j] ** 2;
      bands.push(10 * Math.log10(power + 1e-8));
    }
    const mid = mean(bands);
    frames.push({ total, bands: bands.map((v) => v - mid) });
  }
  if (!frames.length) return;
  const power = frames.map((f) => f.total).sort((a, b) => a - b);
  const lo = percentile(power, 0.29),
    hi = percentile(power, 0.82);
  const active = frames.filter((f) => f.total > power[power.length - 1] * 1e-4);
  const middle = active.filter((f) => f.total >= lo && f.total <= hi);
  const chosen = middle.length < 2 ? active : middle;
  return Array.from({ length: 8 }, (_, k) => median(chosen.map((f) => f.bands[k])));
}

// Three signed bits per band in 2 dB steps. Shrink the estimated EQ
// toward neutral, especially for recordings dominated by a narrow ring.
export function relativeTone(spectrum: number[], center: number[]) {
  const delta = spectrum.map((v, i) => v - center[i]);
  const dc = mean(delta);
  return delta.map((v) => 2 * Math.max(-4, Math.min(3, Math.round(0.31 * (v - dc)))) || 0);
}
// Reuse two existing measurements around the strongest sample. Keep
// the same window and split frequencies as the stored palette profiles.
export function attackTone(audio: Float32Array): [number, number] {
  const n = 16384,
    re = new Float64Array(n),
    im = new Float64Array(n);
  let at = 0;
  for (let i = 1; i < audio.length; i++) if (Math.abs(audio[i]) > Math.abs(audio[at])) at = i;
  re.set(audio.subarray(Math.max(0, at - 2400), at + 9600));
  fft(re, im);
  let low = 0,
    high = 0,
    total = 1e-15;
  for (let i = 0; i <= n / 2; i++) {
    const energy = re[i] ** 2 + im[i] ** 2;
    total += energy;
    if (i < 100) low += energy;
    if (i >= 1200) high += energy;
  }
  return [Math.round(255 * Math.sqrt(low / total)), Math.round(255 * Math.sqrt(high / total))];
}
export type ReferenceTone = { bands: number[]; attack: [number, number] };
export function referenceTone(palette: Palette, audio: Float32Array): ReferenceTone | undefined {
  const center = palette.scene?.center;
  if (!center || center.length !== 8 || !center.every(Number.isFinite)) return;
  const spectrum = shape(audio);
  return spectrum
    ? { bands: relativeTone(spectrum, center), attack: attackTone(audio) }
    : undefined;
}

// Three bytes decode directly from four characters. No additional
// table or audio decode is necessary to choose between two cuts.
export function cutTone(palette: Palette, cut: number) {
  const code = palette.scene?.tone?.slice(cut * 4, cut * 4 + 4);
  if (!code || code.length !== 4) return;
  let raw;
  try {
    raw = atob(code);
  } catch {
    return;
  }
  if (raw.length !== 3) return;
  const n = raw.charCodeAt(0) | (raw.charCodeAt(1) << 8) | (raw.charCodeAt(2) << 16);
  return Array.from({ length: 8 }, (_, i) => (((n >>> (3 * i)) & 7) - 4) * 2);
}
export function nearest(palette: Palette, cuts: number[], target: ReferenceTone) {
  const scores = cuts.map((cut) => {
    const tone = cutTone(palette, cut);
    const attack = palette.timbres?.[cut];
    const distance = !tone
      ? Infinity
      : Math.sqrt(
          mean([
            ...tone.map((v, i) => (v - target.bands[i]) ** 2),
            ...(attack ?? []).map((v, i) => ((v - target.attack[i]) / 4) ** 2),
          ]),
        );
    return { cut, distance };
  });
  return scores.sort((a, b) => a.distance - b.distance);
}
