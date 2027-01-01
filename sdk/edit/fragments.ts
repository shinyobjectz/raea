import type { Fragment, Fragments } from "../fragments";
import { RATE } from "./cut";
import { attacks } from "./cues";

const rate = RATE / 2,
  hop = rate / 50;
type Example = Omit<Fragment, "pcm" | "scale"> & { length: number; rms: number };
const unit = (v: number) => Math.max(0, Math.min(1, v));

// Half-band low-pass before decimation. Keep the stronger channel if a mono
// downmix would erase most of the signal (e.g. opposite polarity).
function mono(pcm: Float32Array) {
  let l = 0,
    r = 0,
    sum = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    l += pcm[i] ** 2;
    r += pcm[i + 1] ** 2;
    sum += (pcm[i] + pcm[i + 1]) ** 2;
  }
  const a = sum < 0.5 * (l + r) ? +(l >= r) : 0.5;
  const x = Float32Array.from(
    { length: pcm.length >> 1 },
    (_, i) => a * pcm[2 * i] + (1 - a) * pcm[2 * i + 1],
  );
  const taps = Array.from({ length: 8 }, (_, j) => {
    const k = 2 * j + 1;
    return (
      (Math.sin((Math.PI * k) / 2) * (0.54 + 0.46 * Math.cos((Math.PI * k) / 16))) / (Math.PI * k)
    );
  });
  return Float32Array.from({ length: Math.ceil(x.length / 2) }, (_, i) => {
    let v = 0.5 * x[2 * i];
    for (let j = 0; j < taps.length; j++) {
      const k = 2 * j + 1;
      v += taps[j] * ((x[2 * i - k] ?? 0) + (x[2 * i + k] ?? 0));
    }
    return v;
  });
}

// Short-time level, direction of change, fluctuation and spectral tilt.
// These are acoustic proxies. A recording doesn't tell us a physical force.
function observe(x: Float32Array, at: number, length: number): Example {
  let power = 0,
    edge = 0,
    early = 0,
    late = 0,
    avg = 0,
    peak = 0;
  const stride = rate / 200;
  for (let i = 0; i < length; i += stride) {
    let e = 0;
    for (let j = i; j < Math.min(length, i + stride); j++) {
      const v = x[at + j];
      e += v * v;
      if (j) edge += (v - x[at + j - 1]) ** 2;
    }
    power += e;
    avg += Math.sqrt(e);
    peak = Math.max(peak, Math.sqrt(e));
    if (i < length / 2) early += e;
    else late += e;
  }
  return {
    at,
    length,
    rms: Math.sqrt(power / length),
    activity: 0,
    rise: (late - early) / (power || 1),
    variation: unit(1 - avg / (Math.ceil(length / stride) * peak || 1)),
    brightness: unit(Math.sqrt(edge / (power || 1)) / 1.5),
  };
}

function encode(x: Float32Array, p: Example, contact: boolean): Fragment {
  const { at, length, rms, ...features } = p;
  const wave = x.slice(at, at + length);
  let peak = 0;
  for (let i = 0; i < length; i++) {
    if (contact) wave[i] *= unit((length - 1 - i) / Math.min(length / 3, 0.035 * rate));
    peak = Math.max(peak, Math.abs(wave[i]));
  }
  // Keep small level contrasts while limiting unusually sharp creases.
  const level = (contact ? 0.061 : 0.042) * (0.65 + 0.5 * p.activity);
  const scale = Math.min(0.85, (level * peak) / rms);
  const bytes = Int8Array.from(wave, (v) =>
    Math.round(
      (127 * Math.sign(v) * Math.log1p((255 * Math.abs(v)) / (peak || 1))) / Math.log(256),
    ),
  );
  return { ...features, at: 2 * at, scale, pcm: Buffer.from(bytes.buffer).toString("base64") };
}

function distance(a: Example, b: Example) {
  return (
    (a.activity - b.activity) ** 2 +
    0.4 * (a.rise - b.rise) ** 2 +
    (a.variation - b.variation) ** 2 +
    2 * (a.brightness - b.brightness) ** 2
  );
}

/** Quantize a passage to representative pieces. Learn how they follow each
 * other from all active windows, without joining across pauses. */
export function fitFragments(
  pcm: Float32Array,
  contact = false,
  hits?: number[],
): Fragments | undefined {
  const x = mono(pcm),
    windows: Example[] = [];
  if (contact) {
    const marks = (hits ?? attacks(pcm).map((a) => a.at)).map((at) => Math.floor(at / 2));
    if (!marks.length) {
      const peak = x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
      if (!peak) return;
      marks.push(x.findIndex((v) => Math.abs(v) >= 0.08 * peak));
    }
    for (const [i, at] of marks.entries()) {
      const length = Math.min(0.27 * rate, x.length - at, (marks[i + 1] ?? Infinity) - at);
      if (at >= 0 && length >= 2) windows.push(observe(x, at, length));
    }
  } else {
    // A few large, slow excursions can turn into repeated thumps when
    // reassembled. Apply a low shelf in proportion to broadband energy.
    const strength = 0.76 * unit(observe(x, 0, x.length).brightness / 0.19);
    let low = 0;
    for (let i = 0; i < x.length; i++) {
      low += 0.038 * (x[i] - low);
      x[i] -= strength * low;
    }
    for (let i = 0; i + 6 * hop <= x.length; i += hop) windows.push(observe(x, i, 6 * hop));
  }
  const peak = windows.reduce((m, w) => Math.max(m, w.rms), 0);
  const active = windows.filter((w) => w.rms > 0.01 * peak);
  if (!active.length) return;
  const levels = active.map((p) => p.rms).sort((a, b) => a - b);
  // Compress the range to reduce the influence of isolated knocks.
  const hi = levels[Math.floor(0.95 * levels.length)],
    low = levels[Math.floor(0.05 * levels.length)];
  for (const p of active)
    p.activity = unit(
      0.5 + Math.log(p.rms / Math.sqrt(hi * low)) / Math.max(1, Math.log(hi / low)),
    );

  const chosen: Example[] = [];
  // Farthest-first vector quantization. Keep prototypes as real waveform
  // windows, avoiding near-duplicates from neighbouring start positions.
  const errors = new Float64Array(active.length).fill(Infinity);
  let winner: Example | undefined = active.reduce((a, b) => (a.rms > b.rms ? a : b));
  while (winner && chosen.length < (contact ? 4 : 12)) {
    const current: Example = winner;
    chosen.push(current);
    winner = undefined;
    let worst = -1;
    for (const [i, w] of active.entries()) {
      if (Math.abs(w.at - current.at) < (contact ? 1 : hop * 3)) errors[i] = -1;
      errors[i] = Math.min(errors[i], distance(current, w));
      // A faint after-sound can be very different from the step that
      // caused it. Favour coverage of the more prominent contacts.
      const priority = contact ? errors[i] * (w.rms / hi) ** 2 : errors[i];
      if (errors[i] >= 0 && priority > worst) {
        worst = priority;
        winner = w;
      }
    }
  }
  const pieces = chosen.map((w) => encode(x, w, contact));
  if (contact) return { contact: true, pieces };
  const next = pieces.map(() => pieces.map(() => 0)),
    labels = new Map<number, number>();
  for (const w of active) {
    let label = 0;
    for (let k = 1; k < chosen.length; k++)
      if (distance(w, chosen[k]) < distance(w, chosen[label])) label = k;
    const prev = labels.get(w.at - 3 * hop);
    if (prev !== undefined) next[prev][label]++;
    labels.set(w.at, label);
  }
  return { pieces, next };
}
