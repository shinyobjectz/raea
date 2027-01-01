// Learn a small temporal filter over picture evidence. All values are
// relative to a shot, so a bright, wide shot doesn't drown out a close-up
// of a tiny mechanism. Training uses these same features and sample clock.
import type { Motion } from "./motion.ts";

export const lags = [-8, -5, -2, -1, 0, 1, 2, 5, 8];
export const columns = 51;
export function contactFeatures({ rows, locations, impacts }: Motion) {
  if (!locations || !impacts || !rows.length || impacts.length !== rows.length) return;
  const x = rows.map((r, i) => {
    const l = Math.max(0, i - 1),
      a = Math.min(i + 1, rows.length - 1),
      b = Math.min(i + 2, rows.length - 1);
    const next = rows[a],
      diff = (k: number) => Math.abs(r[k] - next[k]);
    const [pan, area, support] = locations[i];
    return [
      ...r,
      area,
      support,
      Math.abs(pan - locations[a][0]),
      Math.abs(area - locations[a][1]),
      r[2] / (0.3 + r[0] + next[0]),
      r[3] / (5 + r[1] + next[1]),
      diff(0),
      diff(1),
      diff(2),
      diff(4),
      Math.abs(r[1] + next[1] - rows[l][1] - rows[b][1]),
      Math.abs(locations[l][0] - 2 * pan + locations[a][0]) * support,
      Math.abs(area - 2 * locations[a][1] + locations[b][1]),
      ...impacts[i],
    ];
  });
  const temp = new Float64Array(rows.length);
  for (let k = 0; k < columns; k++) {
    for (let i = 0; i < x.length; i++) temp[i] = x[i][k];
    const scale = temp.sort()[Math.floor(0.96 * rows.length)] + 0.01;
    for (const r of x) r[k] = Math.max(-3, Math.min(3, r[k] / scale));
  }
  return x;
}

export function contactCurve(picture: Motion, encoded: string) {
  let weights: Int8Array;
  try {
    weights = Int8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  } catch {
    return;
  }
  if (weights.length !== columns * lags.length) return;
  const x = contactFeatures(picture);
  if (!x) return;
  const raw = x.map((_, i) => {
    let y = 0,
      j = 0;
    for (const dt of lags) {
      const row = x[Math.max(0, Math.min(i + dt, x.length - 1))];
      for (let k = 0; k < columns; k++) y += row[k] * weights[j++];
    }
    return y;
  });
  const mean = raw.reduce((s, v) => s + v, 0) / raw.length;
  const high = raw.reduce((s, v) => Math.max(s, v), mean) - mean;
  if (high > 0) return raw.map((v) => Math.max(0, (v - mean) / high));
}

// For one contact, a convincing reversal elsewhere in the gesture can beat
// the original proposal. Keep a run of contacts in order by only interpolating
// its selected peaks. A frame sample is an estimate, not an exact clock.
export function refine(curve: number[], t: number, repeated = false) {
  let best = Math.round(t),
    score = 0.14;
  if (!repeated) {
    for (let i = 0; i < curve.length; i++) {
      const value = curve[i] - 0.048 * Math.min(12, Math.abs(i - t));
      if (value > score) {
        score = value;
        best = i;
      }
    }
    if (score === 0.14) return t;
  }
  const left = curve[best - 1],
    mid = curve[best],
    right = curve[best + 1];
  if (!(mid > left && mid > right)) return best;
  return best + (0.5 * (right - left)) / (2 * mid - left - right);
}
