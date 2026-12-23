// A take heard: parakeet-mlx's tokens joined into words, the one place it's done. `raea cut` (apps/cli/src/native.ts)
// and the feed's host (apps/app/host/take.ts) both import it from here (@raea/video/heard), so no app reads a CLI file.

/** A word heard, in the take's own seconds */
export type Heard = { text: string; start: number; end: number };

/** Longest credible spoken word in seconds. Longer transcript spans can include the silence after a word. */
export const SPOKEN_WORD_MAX = 2.5;

/** Parakeet's tokens as words: a token starting with a space starts one, and so does a digit after a letter
 *  ("just" "2%" come as "just" + "2%" with no space). */
export function wordsOf(tokens: Heard[]): Heard[] {
  const out: Heard[] = [];
  for (const t of tokens) {
    const last = out[out.length - 1];
    const starts = t.text.startsWith(" ") || !last || (/^\d/.test(t.text) && /[a-z]$/i.test(last.text));
    if (starts) {
      if (t.text.trim()) out.push({ text: t.text.trim(), start: t.start, end: t.end });
    } else {
      last.text += t.text;
      last.end = t.end;
    }
  }
  return out;
}

/** words said to fill a pause: what take() cuts from a tight clip, the sound rule holds a cut to having none of, and a
 *  caption needn't show. One list (B135) */
export const FILLERS: ReadonlySet<string> = new Set(["um", "uh", "uhm", "umm", "uhh", "er", "erm", "ah", "hmm", "mm", "mhm"]);
export const isFiller = (t: string) => FILLERS.has(t.toLowerCase().replace(/[^a-z]/g, ""));

/** how far (s) two words in a row may be timed over each other and still be timed right: the transcript's own error */
export const JITTER = 0.04;

/** the q-th of `xs` (a span's level every 10 ms, dB): 0.9 is its speech, 0.1 its floor; -100 for none */
export const pct = (xs: number[], q: number) => {
  if (!xs.length) return -100;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
/** the level under which a take is quiet where its speech is at `ref` (dB): 18 under it, or within 6 of the floor, never
 *  closer than 8 to the speech. The sound check holds a cut point to it, and `raea cut` puts its cut points under it */
export const quietUnder = (floor: number, ref: number) => Math.min(ref - 8, Math.max(ref - 18, floor + 6));

/** A take's words as a cut is held to them, in the order given: a word the transcript runs on over the next one ends
 *  in the pause before that word, where the take has one (30 ms under quietUnder, ending within 20 ms of that word's
 *  start); two voices that really overlap have none and keep their times. `raea cut` and `raea check` both read a
 *  take's words through this, so a clip one makes the other passes: Whisper times a sentence's last word to its
 *  segment's end, into the next sentence (12-13: 8% of a street take's words ran 0.3 s or more over the next one, and
 *  `raea check` called 41 of `raea cut`'s 60 clips cut words). `levels` (the take's level every 10 ms, dB) is read only
 *  when a word runs on or the transcript could hide a sentence break. */
export function settled<W extends Heard>(words: W[], levels: () => { start: number; db: number[] }): W[] {
  const out = words.map((w) => ({ ...w }));
  const order = out.map((_, i) => i).sort((p, q) => out[p].start - out[q].start);
  let l: { start: number; db: number[] } | undefined;
  for (let n = 0; n + 1 < order.length; n++) {
    const [a, b] = [out[order[n]], out[order[n + 1]]];
    const overlap = a.end - b.start > JITTER;
    if (!overlap && !(ENDS.test(a.text.trim()) && b.start - a.end <= RUN_ON && a.end - a.start >= 0.45
      && a.end - a.start <= SPOKEN_WORD_MAX && b.end > b.start)) continue;
    l ??= levels();
    const at = (t: number) => Math.max(0, Math.round((t - l!.start) * 100));
    const near = l.db.slice(at(a.start - 0.5), at(Math.max(a.end, b.end) + 0.5));
    const under = quietUnder(pct(near, 0.1), pct(near, 0.9));
    if (!overlap) {
      // A sentence end and the next onset can both be late. An internal dip between
      // syllables is a bad splice even when the frame at the transcript boundary is quiet.
      // Require 200 ms of quiet after speech, then sustained sound starting at least
      // 60 ms before the labelled onset. Preserve the entire onset for the next clip.
      const db = l.db, edge = at(b.start), begin = at(a.start);
      const low = Math.min(under, pct(near, 0.1) + 9);
      if (edge >= db.length || edge - begin < 35 || low <= -85) continue;
      for (let i = edge - 6; i >= Math.max(begin + 28, edge - 40); i--) {
        if (db[i] <= under || db[i - 1] > low || !db.slice(i, i + 6).every(v => v > under)) continue;
        let pause = i;
        while (pause > begin && db[pause - 1] <= low) pause--;
        if (i - pause < 20 || pause - begin < 8 || db.slice(begin, pause).filter(v => v > low).length < 5) continue;
        a.end = l.start + (pause + 4) / 100;
        b.start = l.start + (i - 2) / 100;
        break;
      }
      continue;
    }
    // back from the next word's start, no earlier than 80 ms into this one: three quiet frames in a row are the pause,
    // and the word ends 15 ms into it (as the farm ends a word it widens, farm_words.py)
    const [lo, quiet] = [at(a.start + 0.08), (f: number) => (l!.db[f] ?? 0) <= under];
    let f = at(b.start) + 1;
    while (f >= at(b.start) - 2 && f - 2 >= lo && !(quiet(f) && quiet(f - 1) && quiet(f - 2))) f--;
    if (!near.length || f < at(b.start) - 2 || f - 2 < lo) continue;
    while (f - 1 >= lo && quiet(f - 1)) f--;
    a.end = Math.min(b.start, Math.round((l.start + (f + 1.5) / 100) * 1000) / 1000);
  }
  return out;
}

export const interrupted = (text: string) => /[-–—]$/.test(text.trim());
/** a word that ends a sentence: the line rules below read a take's lines by them */
export const ENDS = /[.?!…]["”’')\]]*$/;
/** how soon (s) the take's next word comes for a line to run straight on past an edge */
export const RUN_ON = 0.15;
export const middle = (w: Heard) => (w.start + w.end) / 2;

/** The words a requested span holds, before its edges move to measured pauses. */
export function selectedWords(words: readonly Heard[], a: number, b: number): Heard[] {
  return words.filter(w => middle(w) > a && middle(w) < b);
}

/** A span [a, b) (s) of a take that ends mid-line: the last word it holds (its middle inside) ends no sentence, and the
 *  take runs straight on into the next (no filler, within RUN_ON of it): those two words, else null, as it is for a take
 *  whose transcript has no sentence ends to read. The sound rule's midLine and take()'s edges read lines by it (B157) */
export function cutLine(words: readonly Heard[], a: number, b: number): { last: Heard; after: Heard } | null {
  if (!words.some((w) => ENDS.test(w.text.trim()))) return null;
  const inside = words.filter((w) => middle(w) >= a && middle(w) < b);
  const last = inside[inside.length - 1];
  if (!last || ENDS.test(last.text.trim())) return null;
  const after = words.find((w) => w.start >= last.end - 0.001 && middle(w) >= b && !isFiller(w.text));
  return after && after.start - last.end <= RUN_ON ? { last, after } : null;
}

/** A span [a, b) (s) of a take that opens on a sentence's tail: two words or fewer up to its first sentence end, in lower
 *  case, the take's word before them within a second, ending no sentence and no filler: the tail and that word, else
 *  null. The sound rule's opensOnTail and take()'s edges read lines by it (B157) */
export function tailOpen(words: readonly Heard[], a: number, b: number): { tail: Heard[]; before: Heard } | null {
  const ws = [...words].sort((p, q) => p.start - q.start);
  const i = ws.findIndex((w) => middle(w) >= a && middle(w) < b);
  if (i < 1) return null;
  const [w, before] = [ws[i], ws[i - 1]];
  const n = ws.slice(i, i + 2).findIndex((x) => ENDS.test(x.text.trim()));
  if (n < 0 || ENDS.test(before.text.trim()) || isFiller(before.text) || w.start - before.end > 1 || !/^[a-z]/.test(w.text.trim())) return null;
  return { tail: ws.slice(i, i + n + 1), before };
}
