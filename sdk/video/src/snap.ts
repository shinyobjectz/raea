// A talking clip's in and out in the gaps between words (12-04, round 22: 10 to 20 clips a render pass started or
// ended inside a word, and `raea goal check`'s sound pack found each only after the full render; sdk/goal
// packs/sound.ts editPoints). A <Video> on a take that has its words beside it (TAKE.words.json, as `raea words`,
// `raea cut` and the goal check write them) moves its clip to the nearest place where neither end cuts a word.
//
// The clip moves whole: its in and out by the same amount, in the take's own time. Its place in the edit and its length
// are its Sequence's and stay as they are, so nothing after it moves and its picture never freezes; what it plays is
// the take a moment earlier or later. Anything timed by hand to this clip's words moves by that much too.
//
// Clips of one take that play on from each other (one's out is the next one's in: a take split only to reframe it, 65%
// of round 22's ends inside words) are one stretch of sound with no edit in it: they move together, by what clears the
// stretch's own ends (snapChains), so the take still plays on unbroken where they join. That needs every clip of the
// edit at once, so it's done where they are placed (timeline.tsx: AbsoluteFill and Series), not by each Video.
import { hasNative, native } from "@raea/app/native";

/** a word of a take, in seconds */
export type TakeWord = { text: string; start: number; end: number };

/** how far a cut may lie inside a word's edge and not cut it (s): word timings are good to about 30 ms, and the sound
 *  pack's edit points allow 20 ms (packs/sound.ts) */
const EDGE = 0.02;
/** how far into a gap a cut sits from the word it leaves or meets, when the gap is wide enough (s): airgaps.ts's pad */
const PAD = 0.08;
/** the most a clip is moved to clear its ends (s): the sound pack's NEAR, where it looks for a gap */
export const SNAP_NEAR = 0.4;

/** the word `t` (s) cuts in two: inside it by more than EDGE */
function wordAt(words: readonly TakeWord[], t: number): TakeWord | undefined {
  return words.find((w) => w.start + EDGE < t && w.end - EDGE > t);
}

/** where in the gaps either side of the word `t` cuts a cut could go instead: the gap before it and the gap after it,
 *  each PAD from the word it meets, or its middle when narrower than two PADs. `edge` says which end of a clip it is:
 *  an in sits near the word it starts on, an out near the word it ends on. */
function gapsAround(words: readonly TakeWord[], w: TakeWord, edge: "in" | "out"): number[] {
  const i = words.indexOf(w);
  const prev = words[i - 1];
  const next = words[i + 1];
  const place = (a: number, b: number) => {
    // [a, b]: the gap; open at either end before the first word or after the last
    if (b - a < 2 * PAD) return (a + b) / 2;
    return edge === "in" ? b - PAD : a + PAD;
  };
  return [place(prev ? prev.end : Math.max(0, w.start - 2 * PAD), w.start), place(w.end, next ? next.start : w.end + 2 * PAD)];
}

/** how close (s) a cut is to a boundary where two words run together to count as on it: the sound pack's SEAM, where
 *  it calls the cut tight (a warning), not a cut word */
const SEAM = 0.03;

/** boundaries between words with no pause (under 80 ms) between them, or over each other: the sound pack's `seams` */
function seamsOf(words: readonly TakeWord[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1];
    const b = words[i];
    if (b.start - a.end < 0.08) out.push(Math.round(((a.end + b.start) / 2) * 1000) / 1000);
  }
  return out;
}

/** One move of a clip's end: where it was, where it went, and the word it cut. */
export type SnapMove = { edge: "in" | "out"; from: number; to: number; word: string; wordFrom: number; wordTo: number };
/** What snapping a clip did: `by` seconds (0 when it stays), the ends it moved off words, and the ends it couldn't. */
export type Snap = { by: number; moved: SnapMove[]; left: { edge: "in" | "out"; at: number; word: string }[] };

/**
 * The clip [tin, tout] of a take (seconds in the take; tout Infinity when it plays to the take's end or its length isn't
 * known) moved by the least amount, within SNAP_NEAR, that leaves neither end inside a word, as the sound pack's edit
 * points judge it (a cut on a boundary where words run together is tight, not a cut word): in a gap if one is near, else
 * on such a boundary. Failing that, the move that leaves the fewest ends inside words. Never moved before the take's
 * start.
 */
export function snapClip(words: readonly TakeWord[], tin: number, tout: number): Snap {
  const ws = [...words].filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start).sort((a, b) => a.start - b.start);
  const seams = seamsOf(ws);
  const onSeam = (t: number) => seams.some((x) => Math.abs(x - t) <= SEAM);
  const ends: ["in" | "out", number][] = [["in", tin], ...(Number.isFinite(tout) ? [["out", tout] as ["out", number]] : [])];
  const cut = (by: number) => ends.filter(([, t]) => !onSeam(t + by) && wordAt(ws, t + by));
  if (!cut(0).length) return { by: 0, moved: [], left: [] };
  const tries = [0];
  const near = (by: number) => {
    for (const [edge, t] of cut(by)) {
      for (const g of gapsAround(ws, wordAt(ws, t + by)!, edge)) tries.push(g - t);
      for (const x of seams) if (Math.abs(x - (t + by)) <= SNAP_NEAR) tries.push(x - t);
    }
  };
  near(0);
  // a try made for one end can land the other in a word: the other's places from there are tried too
  for (const by of [...tries]) near(by);
  // fewest ends in words, then fewest on a boundary between words (a gap is cleaner), then the least move
  const score = (by: number): [number, number, number] => [cut(by).length, ends.filter(([, t]) => onSeam(t + by)).length, Math.abs(by)];
  let best = 0;
  let bs = score(0);
  for (const raw of tries) {
    const by = Math.round(raw * 1000) / 1000;
    if (Math.abs(by) > SNAP_NEAR + 1e-9 || tin + by < 0) continue;
    const sc = score(by);
    if (sc[0] < bs[0] || (sc[0] === bs[0] && (sc[1] < bs[1] || (sc[1] === bs[1] && sc[2] < bs[2])))) [best, bs] = [by, sc];
  }
  // a move that clears no end isn't made
  const by = bs[0] < cut(0).length ? best : 0;
  const moved: SnapMove[] = [];
  for (const [edge, t] of cut(0)) {
    const w = wordAt(ws, t)!;
    if (by !== 0 && !cut(by).some(([e]) => e === edge)) moved.push({ edge, from: t, to: t + by, word: w.text, wordFrom: w.start, wordTo: w.end });
  }
  const left = cut(by).map(([edge, t]) => ({ edge, at: t + by, word: wordAt(ws, t + by)!.text }));
  return { by, moved, left };
}

const stretches = new WeakMap<readonly TakeWord[], Map<string, Snap>>();

/** A clip as the edit places it: its take, and its in and out in the take (s; out Infinity when it plays on to the
 *  take's end). */
export type ClipSpan = { src: string; in: number; out: number };

/**
 * How far (s) to move each clip in its take: clips of one take whose spans meet (one's out within a frame of the next
 * one's in, `join` s) are one stretch, moved together by snapClip of the stretch's first in and last out; `told` names
 * a clip in the render's log.
 */
export function snapChains(clips: readonly ClipSpan[], join: number, told: (i: number) => string = (i) => clips[i].src): number[] {
  const by = clips.map(() => 0);
  const order = clips.map((_, i) => i).sort((a, b) => (clips[a].src < clips[b].src ? -1 : clips[a].src > clips[b].src ? 1 : clips[a].in - clips[b].in));
  let i = 0;
  while (i < order.length) {
    const run = [order[i]];
    while (i + run.length < order.length) {
      const last = clips[run[run.length - 1]];
      const next = clips[order[i + run.length]];
      if (next.src !== last.src || !(Math.abs(next.in - last.out) <= join)) break;
      run.push(order[i + run.length]);
    }
    i += run.length;
    const words = takeWords(clips[run[0]].src);
    if (!words?.length) continue;
    // worked out once a stretch, not each frame the edit's tree is looked through
    const tin = clips[run[0]].in;
    const tout = clips[run[run.length - 1]].out;
    const mine = stretches.get(words) ?? new Map<string, Snap>();
    stretches.set(words, mine);
    let s = mine.get(`${tin}|${tout}`);
    if (s) {
      for (const k of run) by[k] = s.by;
      continue;
    }
    s = snapClip(words, tin, tout);
    mine.set(`${tin}|${tout}`, s);
    if (s.moved.length || s.left.length) tellSnap(run.length > 1 ? `${told(run[0])} (and ${run.length - 1} more of it, played on from it)` : told(run[0]), s);
    for (const k of run) by[k] = s.by;
  }
  return by;
}

/** a words.json as raea writes it ([{text, start_ms, end_ms}], {words: [...]}, or seconds), as the take's words */
export function parseTakeWords(raw: unknown): TakeWord[] {
  const list = (Array.isArray(raw) ? raw : ((raw as { words?: unknown[] } | null)?.words ?? [])) as Record<string, unknown>[];
  return list
    .map((w) => {
      const start = typeof w.start_ms === "number" ? w.start_ms / 1000 : Number(w.start);
      const end = typeof w.end_ms === "number" ? w.end_ms / 1000 : Number(w.end ?? start);
      return { text: String(w.text ?? w.word ?? ""), start, end };
    })
    .filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end));
}

/** where a take's words may be: beside it (TAKE.words.json, or TAKE.mp4.words.json), or, for a take in media/, under
 *  its name in the project's footage/ folder, where raea cloud's projects keep each take's words */
export function takeWordsFiles(src: string): string[] {
  let path = src.split(/[?#]/)[0];
  try {
    path = decodeURI(path);
  } catch {
    // a name with a stray %: as it is
  }
  const stem = path.replace(/\.[^./]+$/, "");
  const out = [`${stem}.words.json`, `${path}.words.json`];
  const name = stem.split("/").pop();
  if (/(^|\/)media\//.test(path) && name) out.push(`footage/${name}.words.json`);
  return out;
}

const read = new Map<string, TakeWord[] | null>();

/** The words of the take `src`, read once from the first words file found (takeWordsFiles); null when there is none or
 *  this isn't the engine (plain bun has no files to read). */
export function takeWords(src: string): TakeWord[] | null {
  if (read.has(src)) return read.get(src)!;
  let got: TakeWord[] | null = null;
  if (hasNative() && !/^[a-z][a-z0-9+.-]*:/i.test(src)) {
    for (const file of takeWordsFiles(src)) {
      try {
        const b64 = native("asset.read", { path: file }).base64;
        const bin = atob(b64);
        const text = typeof TextDecoder === "function" ? new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))) : bin;
        got = parseTakeWords(JSON.parse(text));
        break;
      } catch {
        // not there, or not words: the next place
      }
    }
  }
  read.set(src, got);
  return got;
}

/** forget the words read (a test's, or a take transcribed again while a live edit plays) */
export function forgetTakeWords(): void {
  read.clear();
}

const told = new Set<string>();

/** Says once, on the render's log, what snapping did to a clip of `name`. */
export function tellSnap(name: string, s: Snap): void {
  const t = (x: number) => `${x.toFixed(2)} s`;
  const way = `${Math.round(Math.abs(s.by) * 1000)} ms ${s.by < 0 ? "earlier" : "later"}`;
  const lines = [
    ...s.moved.map((m) => `raea: Video ${name}: its ${m.edge} point at ${t(m.from)} cut “${m.word}” (${t(m.wordFrom)}–${t(m.wordTo)}), so the clip plays ${way} in the take: its ${m.edge} is at ${t(m.to)}, in the gap ${m.to <= m.wordFrom ? "before" : "after"} the word (snap={false} keeps it where it was)`),
    ...s.left.map((l) => `raea: Video ${name}: its ${l.edge} point at ${t(l.at)} still cuts “${l.word}”: no move within ${SNAP_NEAR * 1000} ms clears both ends. Cut it at a pause yourself`),
  ];
  for (const l of lines) {
    if (told.has(l)) continue;
    told.add(l);
    console.warn(l);
  }
}
