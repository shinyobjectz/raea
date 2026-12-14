// A take heard: parakeet-mlx's tokens joined into words, the one place it's done. `raea cut` (apps/cli/src/native.ts)
// and the feed's host (apps/app/host/take.ts) both import it from here (@raea/video/heard), so no app reads a CLI file.

/** A word heard, in the take's own seconds */
export type Heard = { text: string; start: number; end: number };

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
 *  when a word runs on. */
export function settled<W extends Heard>(words: W[], levels: () => { start: number; db: number[] }): W[] {
  const out = words.map((w) => ({ ...w }));
  const order = out.map((_, i) => i).sort((p, q) => out[p].start - out[q].start);
  let l: { start: number; db: number[] } | undefined;
  for (let n = 0; n + 1 < order.length; n++) {
    const [a, b] = [out[order[n]], out[order[n + 1]]];
    if (a.end - b.start <= JITTER) continue;
    l ??= levels();
    const at = (t: number) => Math.max(0, Math.round((t - l!.start) * 100));
    const near = l.db.slice(at(a.start - 0.5), at(Math.max(a.end, b.end) + 0.5));
    const under = quietUnder(pct(near, 0.1), pct(near, 0.9));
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
