// When each word is said, to a hundredth of a second or two. Whoever hears the words is sure of what they are and only
// roughly of when, and a cut that's a tenth of a second late has lost the start of a sentence. So the words are laid
// along the sound by the letters a small model hears in it, and each reaches as far as its own sound does.
import { readFileSync } from "node:fs";
import { model, session, tensor } from "../../zoo/models.ts";
import type { Raw } from "./listen.ts";

const HZ = 16000,
  /** what the letters are heard in, each a fiftieth of a second */
  STEP = 320,
  /** how far off a word may have been said to be, in steps */
  FAR = 6 * 50,
  /** loudness, every two hundredth of a second */
  HOP = HZ / 200,
  /** what's heard at a time, and a little on either side to hear it in, in steps */
  WIN = 20 * 50,
  PAD = 50;
/** How likely each letter that's in the words is, at each step: the blank first, then anything, then each of them. */
export type Letters = { of: Map<string, number>; wide: number; at: Float32Array };

/** A number is said in letters that aren't written, so it's anything at all. */
const plain = (t: string) => (/\p{N}/u.test(t) ? [] : [...t.toLowerCase().normalize("NFC")]);
async function letters(x: Float32Array, words: Raw[]): Promise<Letters> {
  const ears = await session("letters.onnx"),
    known: Record<string, number> = JSON.parse(readFileSync(await model("letters.json"), "utf8")),
    of = new Map<string, number>(),
    // the blank, then anything
    cols = [0, -1];
  for (const c of new Set(words.flatMap((w) => plain(w.text))))
    if (/[\p{L}\p{M}']/u.test(c) && known[c] !== undefined) {
      of.set(c, cols.length);
      cols.push(known[c]);
    }
  const steps = Math.floor(x.length / STEP),
    wide = cols.length,
    at = new Float32Array(steps * wide);
  for (let a = 0; a < steps; a += WIN) {
    // where nobody's near to saying anything, it isn't listened to: it's all blank
    if (!words.some((w) => w.to * 50 > a - FAR && w.from * 50 < a + WIN + FAR)) {
      for (let f = a; f < Math.min(steps, a + WIN); f++) at.fill(-25, f * wide + 1, (f + 1) * wide);
      continue;
    }
    const lo = Math.max(0, a - PAD),
      hi = Math.min(steps, a + WIN + PAD),
      // it needs a little past the last step to hear it
      piece = new Float32Array((hi - lo) * STEP + 80);
    piece.set(x.subarray(lo * STEP, hi * STEP + 80));
    const { logits } = await ears.run({ input_values: tensor(piece, [1, piece.length]) }),
      [, long, many] = logits.dims,
      d = logits.data as Float32Array;
    for (let f = a; f < Math.min(steps, a + WIN); f++) {
      const k = Math.min(long - 1, f - lo) * many;
      let any = -Infinity,
        sum = 0;
      for (let v = 1; v < many; v++) if (d[k + v] > any) any = d[k + v];
      const top = Math.max(any, d[k]);
      for (let v = 0; v < many; v++) sum += Math.exp(d[k + v] - top);
      const all = top + Math.log(sum);
      cols.forEach((v, c) => {
        at[f * wide + c] = Math.max(-25, (v < 0 ? any : d[k + v]) - all);
      });
    }
  }
  await ears.release?.();
  return { of, wide, at };
}
/** The same words, each where it's said. */
export async function align(x: Float32Array, words: Raw[]): Promise<Raw[]> {
  if (!words.length || x.length < HZ / 10) return words;
  return reach(x, words, path(words, await letters(x, words)));
}
/** The best way through the letters in their order: the first and last step of each word. One with no letter the model
 *  knows, such as $60, is whatever is heard there. */
export function path(words: Raw[], { of, wide, at }: Letters): [number, number][] {
  const steps = at.length / wide,
    // a blank before each letter and after the last
    letter: number[] = [0],
    whose: number[] = [0];
  words.forEach((w, i) => {
    const known = plain(w.text).flatMap((c) => of.get(c) ?? []);
    for (const c of known.length ? known : [1]) {
      letter.push(c, 0);
      whose.push(i, i);
    }
  });
  const n = letter.length,
    mid = (s: number) => ((words[whose[s]].from + words[whose[s]].to) / 2) * 50;
  // words are in order, and so is about when they were said
  let late = 0;
  const when = letter.map((_, s) => (late = Math.max(late, mid(s))));
  let was = new Float64Array(n).fill(-Infinity),
    now = new Float64Array(n).fill(-Infinity);
  const from: { lo: number; took: Uint8Array }[] = [];
  let lo = 0,
    hi = 0;
  for (let f = 0; f < steps; f++) {
    const a = lo;
    // the quiet before a word lasts until the word is overdue, however long ago the one before it was
    while (lo < n - 1 && when[lo + 1] < f - FAR) lo++;
    while (hi < n && when[hi] <= f + FAR) hi++;
    // one that's far from everything it was said to be near waits where it was
    if (hi <= lo) hi = lo + 1;
    const took = new Uint8Array(hi - lo);
    for (let s = lo; s < hi; s++) {
      const p = at[f * wide + letter[s]];
      if (!f) {
        now[s] = s < 2 ? p : -Infinity;
        continue;
      }
      let best = s >= a ? was[s] : -Infinity,
        by = 0;
      if (s > 0 && was[s - 1] > best) [best, by] = [was[s - 1], 1];
      // straight from one letter to the next, unless they're the same
      if (s > 1 && letter[s] && letter[s] !== letter[s - 2] && was[s - 2] > best)
        [best, by] = [was[s - 2], 2];
      now[s] = best + p;
      took[s - lo] = by;
    }
    for (let s = Math.max(0, a - 2); s < lo; s++) now[s] = -Infinity;
    from.push({ lo, took });
    [was, now] = [now, was];
    now.fill(-Infinity, Math.max(0, lo - 2), Math.min(n, hi + 2));
  }
  const out: [number, number][] = words.map(() => [-1, -1]);
  let s = n - 1;
  if (!(was[n - 2] < was[n - 1])) s = n - 2;
  if (!Number.isFinite(was[s])) return out;
  for (let f = steps - 1; f >= 0; f--) {
    if (letter[s]) {
      const w = out[whose[s]];
      w[0] = f;
      if (w[1] < 0) w[1] = f;
    }
    s -= from[f].took[s - from[f].lo] ?? 0;
  }
  return out;
}

/** Each word as far as it's heard: back from its first letter and on from its last until it's quiet, or, where one runs
 *  into the next, to the quietest moment between them. */
export function reach(x: Float32Array, words: Raw[], spans: [number, number][]): Raw[] {
  const n = Math.ceil(x.length / HOP),
    level = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    const end = Math.min(x.length, (i + 1) * HOP);
    for (let k = i * HOP; k < end; k++) e += x[k] * x[k];
    level[i] = 10 * Math.log10(e / HOP + 1e-10);
  }
  const PER = STEP / HOP,
    // the room by itself, around here
    room = (i: number) => {
      const near = level.slice(Math.max(0, i - 1000), i + 1000).sort();
      return near[Math.floor(near.length * 0.1)];
    },
    known = words.flatMap((w, i) =>
      spans[i][0] < 0 ? [] : [{ i, a: spans[i][0] * PER, b: (spans[i][1] + 1) * PER }],
    ),
    out = words.map((w) => ({ ...w }));
  const quietest = (a: number, b: number) => {
    let at = a;
    for (let i = a; i < b; i++) if (level[i] < level[at]) at = i;
    return at;
  };
  let before = 0;
  known.forEach(({ i, a, b }, k) => {
    const next = known[k + 1]?.a ?? n,
      loud = Math.max(...level.slice(a, Math.max(b, a + 10))),
      low = Math.min(Math.max(room(a) + 6, loud - 32), loud - 12),
      hush = (at: number) =>
        level[at] < low && (level[at + 1] ?? -99) < low && (level[at - 1] ?? -99) < low;
    let from = a;
    const first = Math.max(before, a - 80);
    while (from > first && !hush(from - 1)) from--;
    if (from === first && first === before && k) from = quietest(before, a);
    let to = Math.min(b, next);
    const last = Math.min(next, b + 100);
    while (to < last && !hush(to)) to++;
    if (to === last && last === next && next < n)
      to = Math.max(b, quietest(Math.min(b, next - 1), next));
    out[i].from = (from * HOP) / HZ;
    out[i].to = (Math.max(to, from + 2) * HOP) / HZ;
    before = Math.max(to, from + 2);
  });
  return out;
}
