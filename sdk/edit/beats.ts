// Where a song's beats are, by Beat This, and its energy at each: heard once for each file, when something asks.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "../path.ts";
import { samples } from "../ffmpeg.ts";
import { fft } from "./listen.ts";
import { session, tensor } from "../../zoo/models.ts";
import { hashOf, Refused } from "./read.ts";

/** In seconds. `start` is the song's first full bar, for <music start>; the beats, and the ones bars begin on, are from there.
 *  `energy` has one for each beat, 0 at the song's calmest to 1 at its fullest, and `parts` is where it changes for good. */
export type Beats = {
  start: number;
  at: number[];
  bars: number[];
  energy: number[];
  parts: Stretch[];
};
type Stretch = { from: number; to: number; energy: number };
const HZ = 22050,
  N = 1024,
  HOP = 441,
  BANDS = 128,
  LONG = 1500,
  EDGE = 6;

/** 128 bands of loudness, 50 times a second, as the model was taught on. */
function bands(x: Float32Array): Float32Array {
  const hz = (m: number) =>
      m < 15 ? (m * 200) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)),
    top = 15 + Math.log(11) / (Math.log(6.4) / 27),
    at = Array.from({ length: BANDS + 2 }, (_, i) => hz(0.45 + ((top - 0.45) * i) / (BANDS + 1))),
    n = 1 + Math.floor(x.length / HOP),
    out = new Float32Array(n * BANDS),
    re = new Float64Array(N),
    im = new Float64Array(N);
  const share = Array.from({ length: N / 2 + 1 }, (_, k) =>
    at.slice(0, BANDS).flatMap((a, m): [number, number][] => {
      const f = (k * HZ) / N,
        w = Math.min((f - a) / (at[m + 1] - a), (at[m + 2] - f) / (at[m + 2] - at[m + 1]));
      return w > 0 ? [[m, w / Math.sqrt(N)]] : [];
    }),
  );
  for (let t = 0; t < n; t++) {
    im.fill(0);
    for (let i = 0; i < N; i++) {
      const k = Math.abs(t * HOP - N / 2 + i);
      re[i] =
        (x[k < x.length ? k : 2 * (x.length - 1) - k] ?? 0) *
        (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    }
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) {
      const loud = Math.hypot(re[k], im[k]);
      for (const [m, w] of share[k]) out[t * BANDS + m] += loud * w;
    }
  }
  return out.map((v) => Math.log1p(1000 * v));
}
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / (l.length || 1),
  round = (x: number) => +x.toFixed(2);
/** How full a song is over the bar around each beat: how loud it is in every band at once, and how much is struck in it. */
function energyOf(all: Float32Array, at: number[], bars: number[]): number[] {
  const n = all.length / BANDS,
    full = new Float32Array(n),
    struck = new Float32Array(n);
  for (let t = 0; t < n; t++)
    for (let m = 0; m < BANDS; m++) {
      const v = all[t * BANDS + m];
      full[t] += v / BANDS;
      if (t) struck[t] += Math.max(0, v - all[(t - 1) * BANDS + m]) / BANDS;
    }
  const beat = (at[at.length - 1] - at[0]) / (at.length - 1),
    half = (Math.round((at.length - 1) / Math.max(1, bars.length - 1)) * beat) / 2,
    over = (l: Float32Array) => {
      const each = at.map((t) =>
          mean([...l.subarray(Math.max(0, (t - half) * (HZ / HOP)), (t + half) * (HZ / HOP))]),
        ),
        by = [...each].sort((a, b) => a - b),
        low = by[Math.floor(by.length * 0.03)],
        high = by[Math.floor((by.length - 1) * 0.97)];
      // a song that's as full from end to end has no rise to find in it
      return each.map((v) => (v - low) / Math.max(high - low, high * 0.25, 1e-6));
    },
    [loud, busy] = [over(full), over(struck)];
  return at.map((_, i) => round(Math.min(1, Math.max(0, loud[i] * 0.7 + busy[i] * 0.3))));
}
/** Its parts: cut in two on the bar where the halves differ most, and each again, while that's by enough to be heard. */
function partsOf({ at, bars, energy }: Pick<Beats, "at" | "bars" | "energy">): Stretch[] {
  const on = bars.map((b) => at.indexOf(b)).filter((i) => i >= 0),
    split = (a: number, b: number): number[] => {
      let best = 0,
        where = 0;
      for (const i of on) {
        if (
          on.filter((x) => x >= a && x < i).length < 4 ||
          on.filter((x) => x >= i && x < b).length < 4
        )
          continue;
        const apart = Math.abs(mean(energy.slice(a, i)) - mean(energy.slice(i, b))),
          sure = apart * Math.sqrt(((i - a) * (b - i)) / (b - a) ** 2) * 2;
        if (apart > 0.15 && sure > best) [best, where] = [sure, i];
      }
      return where ? [...split(a, where), where, ...split(where, b)] : [];
    },
    edges = [0, ...split(0, at.length), at.length];
  return edges.slice(1).map((b, i) => ({
    from: at[edges[i]],
    to: at[b] ?? at[at.length - 1],
    energy: round(mean(energy.slice(edges[i], b))),
  }));
}
/** The moments a line of guesses peaks above even odds. Two side by side are one, between them. */
function peaks(p: Float32Array): number[] {
  const out: number[][] = [];
  for (let i = 0; i < p.length; i++)
    if (p[i] > 0 && p.subarray(Math.max(0, i - 3), i + 4).every((v) => v <= p[i])) {
      if (out.at(-1)?.at(-1) === i - 1) out.at(-1)!.push(i);
      else out.push([i]);
    }
  return out.map((l) => l.reduce((a, b) => a + b) / l.length / (HZ / HOP));
}
export async function beatsOf(file: string): Promise<Beats> {
  if (!existsSync(file)) throw new Refused(`there's no song ${file}`);
  // beside the song: raea can't write where the models are when it's a server's
  const kept = join(dirname(file), `.beats2-${(await hashOf(file)).slice(0, 24)}.json`);
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8"));
  const sound = await samples(file, { rate: HZ }).catch(() => {
    throw new Refused(`${file} has no sound FFmpeg can read`);
  });
  const all = bands(sound),
    n = all.length / BANDS,
    beat = new Float32Array(n),
    bar = new Float32Array(n),
    it = await session("beats.onnx");
  // half a minute at a time, less the edges, where it hasn't heard enough to say
  for (let from = -EDGE; from < n - EDGE; from += LONG - 2 * EDGE) {
    const piece = new Float32Array(LONG * BANDS);
    piece.set(
      all.subarray(Math.max(0, from) * BANDS, (from + LONG) * BANDS),
      Math.max(0, -from) * BANDS,
    );
    const r = await it.run({ spect: tensor(piece, [1, LONG, BANDS]) });
    for (let k = EDGE; k < LONG - EDGE; k++) {
      beat[from + k] = r.beat.data[k];
      bar[from + k] = r.downbeat.data[k];
    }
  }
  const at = peaks(beat);
  if (at.length < 4) throw new Refused(`no beat to be heard in ${file}`);
  const bars = [
      ...new Set(
        peaks(bar).map((t) => at.reduce((a, c) => (Math.abs(c - t) < Math.abs(a - t) ? c : a))),
      ),
    ],
    start = bars[0] ?? at[0],
    from = (l: number[]) => l.filter((t) => t >= start).map((t) => +(t - start).toFixed(3)),
    found = {
      start,
      at: from(at),
      bars: from(bars),
      energy: energyOf(
        all,
        at.filter((t) => t >= start),
        bars,
      ),
    },
    out = { ...found, parts: partsOf(found) };
  writeFileSync(`${kept}.${process.pid}`, JSON.stringify(out));
  renameSync(`${kept}.${process.pid}`, kept);
  return out;
}
