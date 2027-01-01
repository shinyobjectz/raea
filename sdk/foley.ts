// A recipe can be shared. Its moving parts belong to each mounted sound and mix.
import { RATE } from "./edit/cut.ts";
import { type Fragments, fragmentVoice } from "./fragments";
import { seeded as random } from "./dice";
import { type Texture, textureVoice } from "./texture";

export type Material = {
  seed?: number;
  /** Sustained friction level and centre frequency in Hz. */
  noise?: number;
  hz?: number;
  texture?: Texture;
  /** Optional short pieces of recorded material and a fitted controller. */
  fragments?: Fragments;
  /** Recorded share of the sound, from zero (procedural) to one. */
  detail?: number;
  /** Measured gain offsets in dB. One row per pressure and one column per motion, in ascending order. */
  response?: { motion: number[]; pressure: number[]; db: number[][] };
  /** Individual small releases. Density per second, or per unit of forward progress. */
  grain?: number;
  /** The colour of those releases, independent of sustained friction. */
  grainTexture?: Texture;
  /** Broadband edge of a release, from soft (0) to sharp (1). */
  grit?: number;
  density?: number;
  decay?: number;
  /** A single excitation on contact, and the resonant body it excites. */
  impact?: number;
  body?: number;
  resonance?: number;
  /** A continuous oscillator, with optional sweep in Hz over a period in seconds. */
  tone?: number;
  sweep?: number;
  period?: number;
};
export type Drive = {
  /** Local movement and load. 1 is ordinary motion at full pressure. */
  motion?: number;
  pressure?: number;
  /** Multiplier for the rate of small releases, e.g. as a sleeve folds. */
  flex?: number;
  /** How far an irreversible action has travelled. Stopping or retracing releases no new grains. */
  progress?: number;
  /** Frequency multiplier. */
  pitch?: number;
  /** Override the mix of fragments during a gesture. */
  detail?: number;
};
export type Space = {
  /** -1 left to 1 right. Distance in metres, occlusion and room send from 0 to 1. */
  pan?: number;
  distance?: number;
  occlusion?: number;
  room?: number;
  /** Propagation delay from distance, including the pitch shift of a moving source. */
  travel?: boolean;
};
export type Controls = { drive?: Drive; space?: Space };
export type Foley = { foley: Material };

const examples = {
  cloth: {
    noise: 0.15,
    hz: 2400,
    grain: 0.09,
    density: 67,
    decay: 0.015,
    grit: 0.18,
    body: 0.11,
    resonance: 132,
  },
  roll: {
    noise: 0.27,
    hz: 350,
    grain: 0.069,
    density: 306,
    decay: 0.012,
    grit: 0,
    body: 0.093,
    resonance: 108,
  },
  tear: {
    noise: 0.12,
    hz: 4400,
    grain: 0.39,
    density: 440,
    decay: 0.004,
    body: 0.23,
    resonance: 914,
  },
  impact: { impact: 0.85, hz: 1570, decay: 0.042, body: 0.52, resonance: 142 },
  rain: { noise: 0.11, hz: 6700, grain: 0.17, density: 142, decay: 0.013 },
  siren: { tone: 0.22, hz: 550, sweep: 560, period: 1.65 },
};
/** Any combination of textures, grains, contact, resonance and tone. */
export function foley(material: keyof typeof examples | Material, edits: Material = {}): Foley {
  return { foley: { ...(typeof material === "string" ? examples[material] : material), ...edits } };
}
export function isFoley(x: unknown): x is Foley {
  return x !== null && typeof x === "object" && "foley" in x;
}

const tau = 2 * Math.PI,
  clip = (x: number, max = 1) => Math.max(0, Math.min(max, x));
// Between measured speeds and loads interpolate in dB. Outside the measured
// region keep the last correction and let the underlying source follow motion.
function response(table: NonNullable<Material["response"]>, motion: number, pressure: number) {
  function along(xs: number[], at: number, value: (i: number) => number) {
    if (!xs.length) return 0;
    for (let i = 1; i < xs.length; i++) {
      if (at <= xs[i] && xs[i] > xs[i - 1]) {
        const t = clip((at - xs[i - 1]) / (xs[i] - xs[i - 1]));
        return value(i - 1) * (1 - t) + value(i) * t;
      }
    }
    return value(xs.length - 1);
  }
  const db = along(table.pressure, pressure, (j) =>
    along(table.motion, motion, (i) => table.db[j]?.[i] ?? 0),
  );
  return 10 ** (db / 20);
}
/** One continuous performance. Changes arrive once per frame, including during silence. */
export function excite(m: Material) {
  const {
      seed = 1,
      hz = 1500,
      density = 0,
      grain = 0,
      impact = 0,
      body = 0,
      resonance = 180,
      tone = 0,
      sweep = 0,
      period = 1,
      decay = 0.012,
      noise = m.texture ? 0.15 : 0,
    } = m,
    grit = clip(m.grit ?? 1),
    rng = random(seed),
    events = random(seed + 703),
    fragments = m.fragments && fragmentVoice(m.fragments, random(seed + 817), seed),
    texture = m.texture?.bands.length ? textureVoice(m.texture, random(seed + 171)) : undefined,
    grainVoice = m.grainTexture?.bands.length
      ? textureVoice(m.grainTexture, random(seed + 347))
      : undefined,
    grainNoise = random(seed + 349),
    fall = Math.exp(-1 / (RATE * Math.max(0.00025, decay))),
    step = () => -Math.log(Math.max(1e-9, 1 - events()));
  let furthest: number | undefined,
    blend: number | undefined,
    gap = step(),
    pressure = 0,
    burst = impact,
    phase = 0,
    cycle = 0,
    ring = impact,
    ringPhase = 0,
    frequency = 0,
    previous = 0,
    low = 0,
    high = 0,
    load = 0;
  return (
    {
      motion,
      pressure: force = 1,
      flex = 1,
      progress,
      pitch = 1,
      detail = m.detail ?? 0.86,
    }: Drive = {},
    n: number,
  ) => {
    const advance =
      progress === undefined ? undefined : Math.max(0, progress - (furthest ?? progress));
    if (progress !== undefined) furthest = Math.max(furthest ?? progress, progress);
    const speed = clip(motion ?? (advance === undefined ? 1 : (advance * RATE) / n), 4),
      loadGain = clip(force, 3) * (m.response ? response(m.response, speed, force) : 1),
      target = Math.sqrt(speed) * loadGain,
      amount = clip(
        density * Math.max(0, flex) * (advance === undefined ? speed / RATE : advance / n),
        0.98,
      ),
      bend = clip(pitch, 8),
      center = clip(hz * bend * (0.69 + 0.31 * Math.sqrt(speed)), 18000),
      filter = 1 - Math.exp((-tau * center) / RATE),
      thud = (tau * clip(resonance * bend, 15000)) / RATE,
      oscillator = (tau * bend) / RATE,
      sweepStep = tau / (Math.max(0.04, period) * RATE);
    fragments?.drive(speed, loadGain, bend, flex);
    const share = clip(detail);
    blend ??= share;
    return () => {
      pressure += 0.007 * (target - pressure);
      frequency += 0.012 * (filter - frequency);
      // Short fluctuations of pressure on the surface persist across frame boundaries.
      load += 0.002 * (rng() - 0.5 - load);
      gap -= amount;
      if (gap <= 0) {
        gap += step();
        const strength =
          grain *
          (0.2 + events() ** 2) *
          loadGain *
          (advance === undefined ? Math.sqrt(clip(speed)) : 1);
        burst += strength;
        ring += strength * (events() > 0.5 ? 1 : -1);
      }
      const white = rng() * 2 - 1;
      high += frequency * (white - high);
      low += frequency * 0.28 * (high - low);
      const friction = texture ? texture(white, clip(speed)) : high - low;
      const contact = grainVoice
        ? grainVoice(grainNoise() * 2 - 1, clip(speed))
        : (white - previous) * 0.4 * grit + (high - low);
      previous = white;
      let y = pressure * noise * friction * (1 + load * 8) + burst * contact;
      if (body) {
        ringPhase += thud;
        y += body * ring * Math.sin(ringPhase);
        ring *= fall;
      }
      burst *= fall;
      if (tone) {
        phase += oscillator * (hz + sweep * (0.5 - 0.5 * Math.cos(cycle)));
        cycle += sweepStep;
        y +=
          tone *
          pressure *
          (Math.sin(phase) + 0.24 * Math.sin(phase * 2) + 0.09 * Math.sin(phase * 3));
      }
      if (fragments) {
        blend! += 0.003 * (share - blend!);
        const real = fragments.emit() * (m.fragments?.contact ? 1 : pressure);
        return y + blend! * (real - y);
      }
      return y;
    };
  };
}

// A variable read head turns motion towards or away from the listener into Doppler.
// Delay storage is allocated only on request, bounded to one second per source.
function propagation() {
  const size = RATE + 2,
    l = new Float32Array(size),
    r = new Float32Array(size);
  let head = 0;
  return (left: number, right: number, delay: number, out: Float64Array) => {
    l[head] = left;
    r[head] = right;
    const i = Math.floor(delay),
      a = (head - i + size) % size,
      b = (a + size - 1) % size,
      w = delay - i;
    out[0] = l[a] + (l[b] - l[a]) * w;
    out[1] = r[a] + (r[b] - r[a]) * w;
    head = (head + 1) % size;
  };
}

/** Apply listener perspective to an ordinary stereo source or a generated one. */
export function perspective() {
  let travel: ReturnType<typeof propagation> | undefined,
    delay = 0,
    first = true,
    left = 0,
    right = 0,
    lg = 0,
    rg = 0,
    filter = 0,
    wet = 0,
    room: Float32Array[] | undefined,
    at = 0;
  const out = new Float64Array(2);
  return (s: Space = {}, n: number) => {
    const d = clip(s.distance ?? 1, 1e5),
      wall = clip(s.occlusion ?? 0),
      pan = Math.max(-1, Math.min(1, s.pan ?? 0)),
      level = 10 ** (-wall * 0.55) / (1 + 0.32 * Math.max(0, d - 1)),
      l = level * Math.sqrt(1 - pan),
      r = level * Math.sqrt(1 + pan),
      k = 1 / (1 + 0.06 * Math.max(0, d - 1) + wall ** 2 * 13),
      send = clip(s.room ?? 0),
      lag = s.travel ? clip(d / 343) * RATE : 0;
    if (first) {
      delay = lag;
      lg = l;
      rg = r;
      filter = k;
      wet = send;
      first = false;
    }
    if (s.travel) travel ??= propagation();
    if (send && !room) room = [new Float32Array(1423), new Float32Array(2081)];
    const dl = (l - lg) / n,
      dr = (r - rg) / n,
      dk = (k - filter) / n,
      dw = (send - wet) / n,
      dd = (lag - delay) / n;
    return (a: number, b: number) => {
      if (travel) {
        travel(a, b, clip(delay, RATE), out);
        a = out[0];
        b = out[1];
        delay += dd;
      }
      left += filter * (a - left);
      right += filter * (b - right);
      out[0] = left * lg;
      out[1] = right * rg;
      if (room) {
        const i = at % room[0].length,
          j = at % room[1].length,
          x = room[0][i],
          y = room[1][j];
        room[0][i] = wet * out[1] + 0.48 * y;
        room[1][j] = wet * out[0] + 0.51 * x;
        out[0] += 0.55 * x;
        out[1] += 0.55 * y;
        at++;
      }
      lg += dl;
      rg += dr;
      filter += dk;
      wet += dw;
      return out;
    };
  };
}
