import { type Motion, fps } from "./motion.ts";

const clip = (v: number) => Math.max(0, Math.min(v, 1));
function quantile(x: number[], p: number) {
  return [...x].sort((a, b) => a - b)[Math.floor(p * x.length)] ?? 0;
}
function blur(x: number[], sd: number) {
  const n = Math.ceil(4 * sd),
    kernel = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-0.5 * ((i - n) / sd) ** 2));
  const scale = kernel.reduce((s, v) => s + v, 0);
  return x.map(
    (_, j) =>
      kernel.reduce((s, v, i) => s + v * x[Math.max(0, Math.min(x.length - 1, j + i - n))], 0) /
      scale,
  );
}
function relative(x: number[], minimum = 0) {
  const floor = quantile(x, 0.08);
  const max = quantile(x, 0.98);
  return x.map((v) => clip((v - floor) / Math.max(minimum, max - floor, 1e-6)));
}

// A running mean needs two reads per output even for long windows.
function mean25(x: number[]) {
  if (!x.length) return [];
  const read = (i: number) => x[Math.max(0, Math.min(x.length - 1, i))];
  let sum = 0;
  for (let k = -12; k < 12; k++) sum += read(k);
  return x.map((_, i) => {
    sum += read(i + 12);
    const value = sum / 25;
    sum -= read(i - 12);
    return value;
  });
}

// Two frame-level regressions and a shot-level estimate of how percussive
// the motion is. Weights are signed bytes with a scale and bias per output.
export function predict({ rows }: Motion, encoded: string) {
  const weights = new DataView(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer);
  if (weights.byteLength !== 41) throw new Error("Expected a compact motion model");
  const project = (pos: number, x: number[]) => {
    let sum = 0;
    for (let i = 0; i < x.length; i++) sum += weights.getInt8(pos + 8 + i) * x[i];
    return sum * weights.getFloat32(pos, true) + weights.getFloat32(pos + 4, true);
  };
  const n = rows.length || 1;
  const deviation: number[] = [],
    coverage: number[] = [];
  const scale = Array.from({ length: 9 }, (_, k) => {
    const x = rows.map((a) => a[k]).sort((a, b) => a - b);
    if (k === 0 || k === 2 || k === 4) {
      const mean = x.reduce((s, b) => s + b, 0) / n;
      const threshold = x[Math.floor(0.95 * n)] * 0.33 + 0.1;
      deviation.push(Math.sqrt(x.reduce((s, b) => s + (b - mean) ** 2, 0) / n) / (mean + 1));
      coverage.push(x.reduce((s, b) => s + +(b > threshold), 0) / n);
    }
    return (x[Math.floor(0.96 * n)] ?? 0) + 1;
  });
  const drive = rows.map((r) => project(0, [Math.log1p(r[0]), Math.log1p(r[1])]));
  const contact = rows.map((r) =>
    project(
      10,
      r.map((v, k) => Math.min(v / scale[k], 2)),
    ),
  );
  const percussive = clip(project(27, [...deviation, ...coverage]));
  // Smoothing commutes with projection. Filter a single curve per output.
  const sustained = mean25(mean25(drive));
  const energy = relative(
    blur(
      rows.map((r) => r[0]),
      1.1,
    ),
    0.45,
  );
  const activity = relative(sustained, 0.04).map((v, i) => clip(0.58 * v + 0.42 * energy[i]));
  // Keep short movements distinct for latches, releases and impacts.
  const short = relative(blur(drive, 4), 0.04).map((v, i) => clip(0.58 * v + 0.42 * energy[i]));
  return { sustained, contact, activity, short, percussive };
}
export type Signals = ReturnType<typeof predict>;

// Predict relative movement pressure around the principal sound. These
// weights control a continuous envelope only. Never move a contact to the
// loudest predicted frame or decode a reference track while authoring.
export const pressureOffsets = [-14, -9, -6, -4, -2, 0, 1, 2, 4, 6, 9, 14];
export const pressureColumns = [0, 1, 3, 5, 7, 8];
export function pressureCurve({ rows }: Motion, encoded?: string) {
  if (!encoded || !rows.length) return;
  let weights: Int8Array;
  try {
    weights = Int8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  } catch {
    return;
  }
  if (weights.length !== pressureOffsets.length * pressureColumns.length) return;
  const features = rows.map((r) => pressureColumns.map((k) => Math.log1p(r[k])));
  const output = features.map((_, i) => {
    let j = 0,
      value = 0;
    for (const t of pressureOffsets) {
      const frame = features[Math.max(0, Math.min(features.length - 1, i + t))];
      for (const v of frame) value += v * weights[j++];
    }
    return value;
  });
  const pressure = relative(blur(output, 1.35));
  return pressure.some((v) => v > 0.04) ? pressure : undefined;
}

export function movementCurve(signals: Signals) {
  return signals.short.map((v, i) => clip((0.72 * v + 0.28 * signals.activity[i] - 0.12) / 0.88));
}

export function peaks(values: number[], min: number, gap: number) {
  const local: number[] = [];
  for (let i = 0; i < values.length; i++)
    if (values[i] >= min && values[i] > (values[i - 1] ?? 0) && values[i] >= (values[i + 1] ?? 0))
      local.push(i);
  const result: number[] = [];
  const taken = new Uint8Array(values.length);
  for (const k of local.sort((a, b) => values[b] - values[a])) {
    if (taken[k]) continue;
    result.push(k);
    taken.fill(1, Math.max(0, k - gap + 1), k + gap);
  }
  return result.sort((a, b) => a - b);
}
export function strongest(x: number[]) {
  let best = 0;
  for (let i = 1; i < x.length; i++) if (x[i] > x[best]) best = i;
  return best;
}
export function landing({ rows }: Motion, signals: Signals) {
  const speed = blur(
    rows.map((r) => r[0]),
    0.9,
  );
  const halt = speed.map((_, i) => {
    const nearby = (k: number) => speed[Math.max(0, Math.min(speed.length - 1, k))];
    const approach = nearby(i - 1) + nearby(i - 3);
    const after = nearby(i + 2) + nearby(i + 4);
    return Math.max(0, (approach - after) / Math.sqrt(approach + after + 1));
  });
  const support = relative(halt, 0.25);
  return signals.contact.map((v, i) => v * (0.57 + 0.43 * support[i]));
}

// A carried object can move vigorously before its first floor contact.
// Look for a descending edge that reaches a new, sustained level. The
// energy of that edge controls rolling after the load, independently of
// continued motion elsewhere in the frame.
export function floorContact({ support }: Motion) {
  if (!support || support.length < 10) return;
  const energy = support.map((p) => p[1]);
  const min = Math.max(8, 0.045 * quantile(energy, 0.94));
  const active = support.filter((p) => p[1] > min).map((p) => p[0]);
  if (active.length < 7) return;
  const floor = quantile(active, 0.9);
  // Require two frames on the lower plateau to begin, then allow
  // slightly more vertical jitter while the object rolls away.
  const near = (i: number, margin = 0.02) =>
    !!support[i] && energy[i] > min && support[i][0] >= floor - margin;
  for (let i = 4; i < support.length - 3; i++) {
    if (!near(i, 0.01) || !near(i + 1, 0.01)) continue;
    const start = Math.max(0, i - 20);
    const before = support.slice(start, i - 2).filter((p) => p[1] > min && p[0] > floor - 0.38);
    if (
      before.length < 3 ||
      quantile(
        before.map((p) => p[0]),
        0.35,
      ) >
        floor - 0.072
    )
      continue;
    if (support.slice(i, i + 7).filter((_, j) => near(i + j)).length < 4) continue;
    const log = energy.map((e) => Math.log1p(e));
    const score = log.map((_, j) => {
      if (j < i || j > i + 5 || !near(j)) return -Infinity;
      let delta = 0;
      for (let k = 1; k <= 4; k++) delta += log[j - k] - (log[j + k] ?? log[j]);
      return delta - 0.34 * (j - i);
    });
    const at = strongest(score);
    const speed = energy.map((v, k) => (k >= at && near(k) ? Math.sqrt(v) : 0));
    const full =
      quantile(
        speed.filter((v) => v > 0),
        0.86,
      ) || 1;
    return { at, level: blur(speed, 1.18).map((v, k) => (k >= at ? clip(v / full) : 0)) };
  }
}

/** A moving stream can remain nearly fixed in the picture. Find a tile
 * with a sustained narrow highlight absent from the two ends of the shot.
 * If nothing stands out, the caller can use the broader activity estimate. */
export function stream({ streaks }: Motion, { contact }: Signals) {
  const n = streaks.length;
  if (n < fps) return;
  const margin = Math.floor(n / 10);
  let score = 0,
    trace: number[] = [];
  for (let k = 0; k < streaks[0].length; k++) {
    let a = 0,
      b = 0;
    for (let i = 0; i < margin; i++) {
      a += streaks[i][k];
      b += streaks[n - 1 - i][k];
    }
    const floor = Math.max(a, b) / margin + 6;
    let power = 0;
    for (let i = margin; i < n - margin; i++) power += Math.max(0, streaks[i][k] - floor);
    if (power > score) {
      trace = streaks.map((row) => Math.max(0, row[k] - floor));
      score = power;
    }
  }
  if (score < 3 * n) return;
  const x = blur(trace, 1),
    top = quantile(x, 0.93);
  const on = x.findIndex((v) => v > 0.28 * top);
  const end = x.findLastIndex((v) => v > 0.28 * top);
  if (end - on < 6) return;
  const around = (i: number) => {
    const a = Math.max(0, i - 3);
    return a + strongest(contact.slice(a, i + 3));
  };
  // A valve generally closes just before the last of the liquid falls.
  let release = end,
    drop = 0;
  for (let i = Math.round((on + end) / 2); i <= end; i++) {
    const fall = x[i - 2] - (x[i + 2] ?? 0);
    if (fall > drop) {
      release = i;
      drop = fall;
    }
  }
  const start = Math.min(end - 1, around(on));
  const stop = Math.min(end, Math.max(start + 1, around(release)));
  const level = x.map((v, i) =>
    i < start || i > end
      ? 0
      : (0.38 + 0.62 * clip(v / top)) * (i > stop ? 1 - (0.65 * (i - stop)) / (end - stop) : 1),
  );
  return { start, stop, end, level };
}

/** A repeated upward toe excursion in a first-person view precedes loading.
 * The other foot is often offscreen. Keep its events explicitly inferred. */
export function strides({ tips }: Motion) {
  const reach = blur(tips, 0.65);
  const swings = peaks(
    reach.map((v) => 1 - v),
    0.24,
    10,
  ).filter((i) => Math.max(...reach.slice(i, i + 10)) - reach[i] > 0.19);
  if (swings.length < 3) return;
  const gaps = swings.slice(1).map((v, i) => v - swings[i]);
  const period = quantile(gaps, 0.5);
  if (period > 29 || gaps.some((g) => Math.abs(period - g) > 0.35 * period)) return;
  const events: { frame: number; inferred?: boolean }[] = [];
  for (const i of swings) {
    let frame = i + 1;
    while (frame < Math.min(i + 5, tips.length - 1) && tips[frame] < 0.59) frame++;
    const prev = events.at(-1);
    if (prev) events.push({ frame: Math.round((frame + prev.frame) / 2), inferred: true });
    if (frame < tips.length) events.push({ frame });
  }
  return events;
}

/** A passing walker may occupy very little of the picture. Use changes in
 * the busiest tile so water or moving scenery elsewhere has less influence.
 * Start with visible peaks, then fill only gaps supported by a rhythm. */
export function passing({ rows }: Motion, signals: Signals, quick: boolean) {
  const speed = relative(
    blur(
      rows.map((r) => r[1]),
      0.92,
    ),
    3,
  );
  const stop = relative(
    blur(
      rows.map((r) => r[4]),
      0.72,
    ),
    0.12,
  );
  const contacts = relative(blur(signals.contact, 0.75), 0.01);
  const strength = speed.map((s, i) => Math.sqrt(s) * (0.47 + 0.37 * contacts[i] + 0.16 * stop[i]));
  const background = quantile(
    rows.map((r) => r[1]),
    0.15,
  );
  const centers = peaks(strength, background > 12 ? 0.45 : 0.3, quick ? 5 : 9);
  const steps: { frame: number; inferred?: boolean; intensity: number }[] = [];
  const gaps = centers.slice(1).map((v, i) => v - centers[i]);
  const cadence = quantile(gaps, 0.5);
  for (const [i, frame] of centers.entries()) {
    const gap = gaps[i - 1];
    if (centers.length >= 3 && gap > cadence * 1.55 && gap < cadence * 2.45) {
      const middle = Math.round(frame - gap / 2);
      if (strength[middle] > 0.2) steps.push({ frame: middle, inferred: true, intensity: 0.48 });
    }
    steps.push({ frame, intensity: strength[frame] });
  }
  return steps;
}

/** Score the end of a broad stroke separately from the handle touching or
 * releasing. The two often have very different durations and levels. */
export function closing(picture: Motion, s: Signals) {
  const strokes = peaks(s.short, 0.6, Math.round(fps * 0.64));
  const stop = landing(picture, s);
  const ends = strokes.map((mid) => {
    let i = mid;
    while (i + 1 < s.short.length && i - mid < fps * 0.55 && s.short[i + 1] > s.short[mid] * 0.52)
      i++;
    const speed = picture.rows[mid][0];
    const strike = stop[i] ?? 0;
    const after = s.short[Math.min(i + 6, s.short.length - 1)];
    const score = (i - mid + 1) * s.short[mid] * (1 + speed * 0.03) * (1 + strike - after * 0.6);
    return { mid, i, score };
  });
  const main = ends.sort((a, b) => b.score - a.score)[0];
  if (!main) return { panel: strongest(stop) };
  const first = strokes[0];
  const last = strokes.at(-1)!;
  return {
    panel: main.i,
    grip: first + fps < main.mid ? first : undefined,
    release: last - main.i > fps / 2 ? last : undefined,
  };
}

/** In a two-stage press the hand or tool can travel much farther than
 * the mechanism. Find a smaller movement following a pause. */
export function press(picture: Motion, s: Signals, early: boolean) {
  const speed = blur(
    picture.rows.map((r) => r[1]),
    0.6,
  );
  const first = strongest(s.short);
  const top = quantile(speed, 0.98);
  const shoulders = peaks(speed, top * 0.05, 4);
  const subs = shoulders.filter((i) => {
    const prior = Math.min(...speed.slice(Math.max(0, i - 6), i));
    return prior < 0.49 * speed[i] && speed[i] < top * 0.48;
  });
  if (early) {
    const reach = shoulders.find((i) => i < first && speed[i] > top * 0.2);
    if (reach !== undefined) {
      const low = speed.findIndex((v, i) => i > reach && i < first && v < 0.2 * speed[reach]);
      if (low > 0) {
        const rise = speed.findIndex((v, i) => i > low && i < first && v > 0.28 * speed[reach]);
        if (rise > low) return rise;
      }
    }
  }
  const candidates = early ? subs.filter((i) => i < first) : subs.filter((i) => i > first);
  return candidates.length ? candidates[0] : strongest(s.contact);
}

/** Fast reversals in the same area carry information about fine grains
 * even when the container is stationary. Mix with activity so a constant
 * stream needn't disappear when the hand stops. */
export function granular({ rows }: Motion, s: Signals) {
  const flicker = blur(
    rows.map((r) => r[2] / (0.25 + r[0])),
    3,
  );
  const moving = blur(
    rows.map((r) => r[2]),
    2,
  );
  const high = Math.max(0.22, quantile(flicker, 0.9));
  return flicker.map((v, i) => {
    const flow = clip((v - 0.095) / (high - 0.095)) * clip(moving[i] / 0.25);
    return clip(0.8 * flow + 0.25 * s.activity[i]);
  });
}

/** A stroke makes a broad speed peak followed by a turn. The clack belongs
 * near that turn. Pair each with the preceding movement, including strokes
 * at the edges of a shot and occasional changes of speed. */
export function cycles({ rows }: Motion) {
  const speed = blur(
    rows.map((r) => r[0]),
    1.1,
  );
  const high = quantile(speed, 0.94);
  const strokes = peaks(speed, 0.28 * high, 6);
  const ends: { at: number; strength: number }[] = [];
  for (const [k, frame] of strokes.entries()) {
    const next = Math.min(strokes[k + 1] ?? rows.length, frame + 13);
    let at = frame;
    for (let i = frame + 1; i < next; i++) if (speed[i] < speed[at]) at = i;
    if (speed[at] > 0.73 * speed[frame]) continue;
    ends.push({ at, strength: clip(speed[frame] / high) });
  }
  return ends;
}

/** Decide whether the proposed accent is still on an approach. If there
 * is a clean fall in speed immediately ahead, find the middle of that
 * deceleration. Leave rebounds and small ambiguous motions alone. */
export function arrivals({ rows }: Motion) {
  const speed = blur(
    rows.map((r) => r[0]),
    0.8,
  );
  const exposure = rows.map((r) => (r[7] > 75 ? r[0] : 0));
  const flash = strongest(exposure);
  return (frame: number, light = false) => {
    if (light && exposure[flash] > 70) return flash;
    const high = Math.max(...speed.slice(Math.max(0, frame - 4), frame + 1));
    if (high < 1 || speed[frame] < 0.87 * high) return frame;
    for (let j = frame + 1; j <= Math.min(frame + 6, speed.length - 2); j++) {
      if (speed[j] > high * 1.18) break;
      if (speed[j] < high * 0.46 && speed[j + 1] < high * 0.46) return j;
    }
    return frame;
  };
}

export function strokes({ rows }: Motion) {
  const x = blur(
    rows.map((r) => r[0]),
    1.15,
  );
  const high = quantile(x, 0.95);
  const events = peaks(x, 0.22 * high, Math.round(0.52 * fps)).filter((i) => {
    const low = Math.min(...x.slice(Math.max(0, i - 8), i + 1));
    return x[i] - low > 0.12 * high;
  });
  return events.length ? events : [strongest(x)];
}

/** A pressure burst can leave a bright deposit that remains after the
 * trigger moves. Prefer changes that persist for several frames. */
export function deposits({ highlights }: Motion) {
  if (!highlights?.length) return [];
  const y = highlights;
  const changes = y.map((_, i) =>
    i >= 3 && i + 2 < y.length
      ? Math.min(y[i], y[i + 1], y[i + 2]) - Math.max(y[i - 3], y[i - 2], y[i - 1])
      : 0,
  );
  const high = changes[strongest(changes)];
  if (high < 8) return [];
  return peaks(changes, Math.max(8, 0.48 * high), Math.round(fps * 0.32)).map((i) => {
    // The mark grows during the discharge. Place the centre of the
    // burst between first appearance and the initial plateau.
    let end = i;
    while (end < i + 4 && y[end + 1] > y[end]) end++;
    return (i + end) / 2;
  });
}
