// Region times are samples at 48 kHz, including the accent to put on a beat.
// These routines are pure PCM operations shared by the command and the browser.
import { fft } from "./edit/fft";

export type SampleRegion = { from: number; to: number; accent: number };
const rate = 48000;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Find the active span and an initial anchor. Retain a little room on each side. */
export function suggestRegion(x: Float32Array): SampleRegion {
  const hop = 240;
  const power = new Float32Array(Math.ceil(x.length / hop));
  let top = 0;
  for (let i = 0; i < x.length; i++) {
    const j = Math.floor(i / hop);
    power[j] += x[i] * x[i];
    top = Math.max(top, power[j]);
  }
  if (!top) return { from: 0, to: x.length, accent: 0 };
  // A room tone or a fan may already be present at the start of a clip.
  // Estimate its level without assuming a particular leading silence.
  const floor = power.slice().sort()[Math.floor(power.length * 0.12)];
  const threshold = Math.min(top * 0.11, 4 * floor);
  const begin = power.findIndex((v) => v > Math.max(threshold, top * 0.006));
  const last = power.findLastIndex((v) => v > Math.max(threshold * 0.6, top * 0.002));
  const window = power.subarray(begin, begin + 32);
  const stress = Math.max(...window) * 0.19;
  const strong = window.findIndex((v) => v >= stress);
  let onset = (begin + Math.max(0, strong)) * hop;
  const trigger = Math.sqrt(power[Math.floor(onset / hop)] / hop) * 0.18;
  while (onset < x.length - 1 && Math.abs(x[onset]) < trigger) onset++;
  return {
    from: Math.max(0, (begin - 15) * hop),
    to: Math.min(x.length, (last + 23) * hop),
    accent: onset,
  };
}

/** Same-length voice alternative. Remove rumble, estimate the stationary noise
 * floor from quiet windows, and use bounded, phase-preserving attenuation.
 * No model, time shifts, hard gating, dynamics replacement or automatic edits. */
export function cleanVoice(input: Float32Array) {
  const y = new Float32Array(input.length);
  const w = Math.tan((Math.PI * 82) / rate),
    n = 1 / (1 + Math.SQRT2 * w + w * w),
    a = 2 * (w * w - 1) * n,
    b = (1 - Math.SQRT2 * w + w * w) * n;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < y.length; i++) {
    const x = input[i];
    y[i] = n * (x - 2 * x1 + x2) - a * y1 - b * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y[i];
  }
  const N = 1024,
    H = N / 4;
  if (y.length < N * 3) return y;
  const levels: { p: number; at: number }[] = [];
  for (let at = 0; at + N <= y.length; at += H) {
    let p = 0;
    for (let j = at; j < at + N; j++) p += y[j] * y[j];
    if (p > 1e-13) levels.push({ p, at });
  }
  if (levels.length < 8) return y;
  const count = Math.max(2, Math.floor(levels.length * 0.13));
  levels.sort((a, b) => a.p - b.p);
  if (levels[count].p > levels.at(-1)!.p * 0.12) return y;
  const re = new Float64Array(N),
    im = new Float64Array(N),
    win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const forward = (at: number) => {
    for (let j = 0; j < N; j++) re[j] = (y[at + j] ?? 0) * win[j];
    im.fill(0);
    fft(re, im);
  };
  const profile = new Float64Array(N / 2 + 1);
  for (let j = 0; j < count; j++) {
    forward(levels[j].at);
    for (let k = 0; k < profile.length; k++) profile[k] += (re[k] * re[k] + im[k] * im[k]) / count;
  }
  const out = new Float32Array(y.length),
    gains = new Float64Array(profile.length).fill(1);
  for (let at = H - N; at < y.length; at += H) {
    forward(at);
    for (let k = 0; k < profile.length; k++) {
      const magnitude = re[k] * re[k] + im[k] * im[k];
      const target = Math.max(0.46, Math.sqrt(magnitude / (magnitude + 1.6 * profile[k] + 1e-18)));
      gains[k] += (target - gains[k]) * (target > gains[k] ? 0.76 : 0.36);
    }
    for (let k = 0; k < N; k++) {
      const j = Math.min(k, N - k);
      const g = ((gains[j - 1] ?? gains[j]) + 2 * gains[j] + (gains[j + 1] ?? gains[j])) * 0.25;
      re[k] *= g;
      im[k] *= -g;
    }
    fft(re, im);
    for (let k = Math.max(0, -at); k < Math.min(N, y.length - at); k++)
      out[at + k] += (re[k] * win[k]) / (1.5 * N);
  }
  return out;
}

/** Equal stereo RMS for audition, with shared headroom. Never touch the inputs. */
export function matchSamples(raw: Float32Array[], clean: Float32Array[]) {
  function stats(xs: Float32Array[]) {
    let power = 0,
      peak = 0,
      n = 0;
    for (const x of xs)
      for (let i = 0; i < x.length; i++) {
        power += x[i] * x[i];
        peak = Math.max(peak, Math.abs(x[i]));
        n++;
      }
    return { rms: Math.sqrt(power / Math.max(1, n)), peak };
  }
  const a = stats(raw),
    b = stats(clean);
  const ref = Math.min(
    0.109,
    a.rms * 16,
    b.rms * 16,
    (0.86 * a.rms) / Math.max(1e-9, a.peak),
    (0.86 * b.rms) / Math.max(1e-9, b.peak),
  );
  const scales = ref > 0 ? [ref / a.rms, ref / b.rms] : [1, 1];
  return [raw, clean].map((arr, i) => arr.map((x) => x.map((sample) => sample * scales[i])));
}

/** Transpose by resampling. The lead-in scales with the playback rate.
 * A little low-pass filtering before an upward shift keeps treble from folding. */
export function sampleSlice(input: Float32Array, region: SampleRegion, semitones = 0) {
  const from = clamp(Math.round(region.from), 0, input.length);
  const to = clamp(Math.round(region.to), from, input.length);
  if (!Number.isFinite(semitones) || Math.abs(semitones) > 96)
    throw RangeError("Pitch must be within eight octaves.");
  const speed = 2 ** (semitones / 12);
  const pcm = new Float32Array(Math.ceil((to - from) / speed));
  const accent = clamp(Math.round((region.accent - from) / speed), 0, Math.max(0, pcm.length - 1));
  const fadeIn = Math.min(120, accent, Math.floor(pcm.length / 5));
  const fadeOut = Math.min(650, pcm.length - 1 - accent, Math.floor(pcm.length / 5));
  const cutoff = 0.9 / Math.max(1, speed);
  const sinc = (z: number) => (Math.abs(z) < 1e-8 ? 1 : Math.sin(Math.PI * z) / (Math.PI * z));
  for (let i = 0; i < pcm.length; i++) {
    const pos = i * speed + from;
    let y = 0;
    if (speed === 1) y = input[from + i];
    else
      for (
        let k = Math.max(from, Math.floor(pos) - 7);
        k <= Math.min(to - 1, Math.floor(pos) + 8);
        k++
      ) {
        const d = pos - k;
        y += input[k] * cutoff * sinc(d * cutoff) * sinc(d / 8);
      }
    const edge = Math.min(
      1,
      fadeIn > 0 ? i / fadeIn : 1,
      fadeOut > 0 ? (pcm.length - 1 - i) / fadeOut : 1,
    );
    pcm[i] = y * (0.5 - 0.5 * Math.cos(Math.PI * edge));
  }
  return { pcm, accent };
}
