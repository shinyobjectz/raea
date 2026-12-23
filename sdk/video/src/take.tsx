// take() and <Clip>: a clip of a take whose edges can't cut a word, and whose words go with it (12-09, Shane: "captions
// by whisper ... a component that auto-sources words or timing when the cut changes ... the agent just places the
// component and then designs the animations").
//
//   const take = takes({ Interview2: { src, words } }, points);   // each take's file and words.json; points from raea check -o
//   const a = take("Interview2", 12.1, 18.4);                     // rough seconds, or
//   const b = take("Interview2", "we started", "every day");      // a line's first and last words
//   <Series.Sequence durationInFrames={a.frames}>
//     <Clip of={a}><Captions>{(words, saying) => ...}</Captions></Clip>
//   </Series.Sequence>
//
// Each edge is moved to the nearest place the render check passes a clip's in or out (the take's points, which
// `raea check TAKE -o T.points.json` makes from its words and its sound: a word's sound often runs 0.2-0.3 s past where
// the transcript ends it). The length comes from the same edges, so a Series of clips has no gap, and the words come
// from the take where the clip now sits, so a caption can't lead or lag its words. Nothing here is drawn but the take.
//
// 12-07 to 12-08: Cut.tsx did this for the box (raea #421) and went with the templates (#467); rounds after it averaged
// 40-80 faults at their first look, most of them a typed second inside a word.
//
// A clip is tight (12-14, Shane on a street-interview round: "no quality or air gap cuts, it's just a rough cut"): its
// silent lead-in and tail are trimmed to a breath, every pause inside it longer than `tight` (0.25 s) is cut down to
// that beat, and a filler ("um", "uh") or a repeated start ("this is this is") comes out, each cut only where the take's
// places say it's clean. What's left plays as the clip's `parts`: <Clip> joins them with a few milliseconds of fade so
// no join clicks, and punches in on each jump so the picture's skip reads as a cut. `tight: false` keeps a clip as it
// was said, for a pause that is the beat.
import type { CSSProperties, ReactNode } from "react";
import { useLocalTime, type TimelineWord } from "@raea/app/clock";
import type { GapWord } from "./airgaps";
import { cutLine, ENDS, interrupted, isFiller, SPOKEN_WORD_MAX, tailOpen } from "./heard";
import { findPhrase } from "./phrase";
import { Video, type VideoProps } from "./media";
import { Sequence } from "./timeline";
import { ClipWordsContext } from "./words";

/** where a clip of a take may start (`in`) and end (`out`), [first, last] in the take's seconds (raea check -o) */
export interface Places {
  /** where a clip may start: [first, last] pairs, in the take's seconds */
  in: number[][];
  /** where a clip may end: [first, last] pairs, in the take's seconds */
  out: number[][];
  /** Audible spans in transcript gaps that automatic tightening must preserve (source seconds). */
  protected?: number[][];
}

/** one take as prep gives it: its file (as <Video> takes it), its transcript, and its places when they were made */
export interface TakeSource {
  /** the take's file, as <Video> takes it */
  src: string;
  /** TAKE.words.json: [{text, start_ms, end_ms}] (or seconds, start and end), or {words: [...]} */
  words: readonly GapWord[] | { words: readonly GapWord[] };
  /** where its clips may start and end, when they were made */
  points?: Places;
}

/** a clip of a take, ready to play: its edges in the composition's frames (as <Video> takes startFrom and endAt) */
export interface Take {
  /** the clip's name */
  name: string;
  /** the take's file */
  src: string;
  /** the take's frame the clip starts on */
  startFrom: number;
  /** the take's frame it stops before */
  endAt: number;
  /** how long it plays: its parts' frames, end to end. A Sequence holding it is this long */
  frames: number;
  /** what plays, in order: the take's spans left once its pauses, fillers and repeats are cut (one part when none is) */
  parts: Part[];
  /** the words heard in it, in its own frames (0 is its first frame) */
  words: TimelineWord[];
  /** its edges in the take's seconds, as the check reads them */
  seconds: [number, number];
  /** true when the take had no places and its edges were set off its words alone (raea check then backs them) */
  rough: boolean;
}

export interface TakeOptions {
  /** the composition's frame rate (30) */
  fps?: number;
  /** how far an edge may move to reach a clean place (s): past it, the line is no longer the one meant (0.8) */
  reach?: number;
  /** whole lines (true): an edge that would end a line short or open on a sentence's tail moves to the nearest place a
   *  line ends or starts whole (within 1.5 s), and a clip with none near is refused with the nearest. false keeps the
   *  edges where given, for a fragment that is the beat */
  lines?: boolean;
  /** the longest pause left inside the clip (s), 0.25 by default, the pace of an edited social cut; the lead-in before
   *  its first word and the tail after its last are trimmed to a breath, and fillers and repeated starts come out.
   *  false plays it as it was said */
  tight?: number | false;
}

/** what a tight clip keeps before its first word and after its last (s): a breath, so a join of two lines is ~0.2 s */
const LEAD = 0.08;
const TAIL = 0.14;
/** the shortest cut a tight clip makes (s): less is a skip no one hears */
const LEAST_CUT = 0.1;
const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, "");

/** the words a tight clip takes out, by index: fillers, and the first copy of a run said twice ("this is this is") */
export function dropped(ws: { text: string }[]): Set<number> {
  const out = new Set<number>();
  const b = ws.map((w) => bare(w.text));
  b.forEach((t, i) => {
    if (isFiller(t)) out.add(i);
  });
  for (let i = 0; i < b.length; i++)
    for (let k = 3; k >= 1; k--) {
      if (i + 2 * k > b.length) continue;
      let same = true;
      for (let j = 0; j < k && same; j++) same = !!b[i + j] && b[i + j] === b[i + k + j];
      // a one-word repeat is a stutter ("I I think"), but "very very" or "no no" can be meant: only short words
      if (same && (k > 1 || b[i].length <= 2)) {
        for (let j = 0; j < k; j++) out.add(i + j);
        i += k - 1;
        break;
      }
    }
  return out;
}

/** the frame in `ranges` inside [lo, hi] (s) nearest `at` (s), or null */
function within(at: number, ranges: number[][], lo: number, hi: number, fps: number): number | null {
  const clipped = ranges.map(([a, b]) => [Math.max(a, lo), Math.min(b, hi)]).filter(([a, b]) => b >= a);
  return place(Math.min(Math.max(at, lo), hi), clipped, fps, Infinity);
}

/** a clip's parts: [s, e) (frames) less its silent lead and tail, its long pauses, fillers and repeats, each cut on a
 *  clean place (places.out where a part ends, places.in where one starts) */
function tightParts(
  ws: { text: string; start: number; end: number }[],
  s: number,
  e: number,
  places: Places,
  fps: number,
  gap: number,
  measured: boolean,
): [number, number][] {
  const inside = ws.filter((w) => ((w.start + w.end) / 2) * fps >= s && ((w.start + w.end) / 2) * fps < e).sort((x, y) => x.start - y.start);
  if (!inside.length) return [[s, e]];
  const protectedAudio = (a: number, b: number) => places.protected?.some(([lo, hi]) => lo * fps < b && hi * fps > a);
  const drop = dropped(inside);
  const kept = inside.map((w, i) => ({ ...w, i })).filter((w) => !drop.has(w.i));
  if (!kept.length) return [[s, e]];
  const least = Math.round(LEAST_CUT * fps);
  // a word taken out with no clean place beside it (a stutter or an "uh" run straight into the next word: 12-14, a
  // street round kept "this is this is Gigi" and "uh, sounds great") is cut at the words' edge, the frame nearest
  // between [lo, hi] (s): <Clip>'s join fade keeps it from clicking
  const edge = (lo: number, hi: number) => Math.round(((lo + Math.max(lo, hi)) / 2) * fps);
  // the lead-in: from the clip's start (or the last word taken out before the first kept) to just before the first kept
  const first = kept[0];
  const lastOutBefore = inside.slice(0, first.i).reduce((t, w) => Math.max(t, w.end), s / fps);
  let a = s;
  if ((measured && first.start - lastOutBefore > LEAD) || first.i > 0) {
    const f = within(first.start - LEAD, places.in, lastOutBefore, first.start, fps) ?? (first.i > 0 ? edge(lastOutBefore, first.start) : null);
    if (f !== null && f > s && !protectedAudio(s, f)) a = f;
  }
  const last = kept[kept.length - 1];
  const firstOutAfter = inside.slice(last.i + 1).reduce((t, w) => Math.min(t, w.start), e / fps);
  let b = e;
  if ((measured && firstOutAfter - last.end > TAIL) || last.i < inside.length - 1) {
    const f = within(last.end + TAIL, places.out, last.end, firstOutAfter, fps) ?? (last.i < inside.length - 1 ? edge(last.end, firstOutAfter) : null);
    if (f !== null && f < e && !protectedAudio(f, e)) b = f;
  }
  const cuts: [number, number][] = [];
  for (let k = 1; k < kept.length; k++) {
    const p = kept[k - 1];
    const n = kept[k];
    const between = inside.slice(p.i + 1, n.i);
    if (!between.length && (!measured || n.start - p.end <= gap + 0.005)) continue;
    // where the part before may end: after p, before anything taken out; where the next may start: after what's taken
    // out, before n
    const outHi = between.length ? between[0].start : n.start;
    const inLo = between.length ? Math.max(...between.map((w) => w.end)) : p.end;
    const o = within(p.end + gap / 2, places.out, p.end, outHi, fps) ?? (between.length ? edge(p.end, outHi) : null);
    if (o === null) continue;
    const i = within(n.start - gap / 2, places.in, Math.max(inLo, o / fps), n.start, fps) ?? (between.length ? edge(Math.max(inLo, o / fps), n.start) : null);
    if (i === null || i - o < least || protectedAudio(o, i)) continue;
    cuts.push([o, i]);
  }
  const parts: [number, number][] = [];
  let at = a;
  for (const [o, i] of cuts) {
    if (o > at) parts.push([at, o]);
    at = i;
  }
  if (b > at) parts.push([at, b]);
  return parts.length ? parts : [[s, e]];
}

/** one span of the take a clip plays: the take's frames [startFrom, endAt), from the clip's frame `at` */
export interface Part {
  /** the take's frame it starts on */
  startFrom: number;
  /** the take's frame it stops before */
  endAt: number;
  /** how long it plays: endAt - startFrom */
  frames: number;
  /** the clip's frame it starts on */
  at: number;
}

/** an edge, in the take's seconds or as a phrase said in it */
export type Edge = number | string;

/** a take's words in seconds, in order */
function heard(src: TakeSource): { text: string; start: number; end: number }[] {
  const ws = Array.isArray(src.words) ? src.words : (src.words as { words: readonly GapWord[] }).words ?? [];
  return ws
    .map((w) => ({
      text: w.text,
      start: w.start ?? (w.start_ms ?? NaN) / 1000,
      end: w.end ?? (w.end_ms ?? NaN) / 1000,
    }))
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end));
}

/** places off the words alone, for a take with no points: where one word ends and the next hasn't begun, a little past
 *  the one before (its sound runs on: up to 0.25 s, or 60% of the pause) and a little before the next (up to 0.05 s, or
 *  40%); where they touch, that one point; where they overlap (two people talking), none. Before the first, after the last */
export function roughPlaces(words: { start: number; end: number }[]): Places {
  const r: number[][] = [];
  let prev = -Infinity;
  for (const w of words) {
    if (prev === -Infinity) {
      if (w.start - 0.05 >= 0) r.push([0, w.start - 0.05]);
    } else if (w.start >= prev) {
      const g = w.start - prev;
      r.push([prev + Math.min(0.25, g * 0.6), w.start - Math.min(0.05, g * 0.4)]);
    }
    prev = Math.max(prev, w.end);
  }
  r.push([prev === -Infinity ? 0 : prev + 0.25, 1e6]);
  return { in: r, out: r };
}

/** the frame inside one of `ranges` nearest `at` (seconds), within `reach`; with `side`, only one at or before (-1) or
 *  at or after (1) `at`. raea #421's place(), kept */
export function place(at: number, ranges: number[][], fps: number, reach: number, side: -1 | 0 | 1 = 0): number | null {
  let best: number | null = null;
  let sided: number | null = null;
  const d = (f: number) => Math.abs(f / fps - at);
  for (const [a, b] of ranges) {
    const lo = Math.ceil(a * fps - 1e-6);
    const hi = Math.floor(b * fps + 1e-6);
    if (lo > hi) continue;
    const f = Math.min(Math.max(Math.round(at * fps), lo), hi);
    if (d(f) <= reach && (best === null || d(f) < d(best))) best = f;
    if (side) {
      // the nearest frame on the asked side inside this range
      const g = side < 0 ? Math.min(hi, Math.floor(at * fps + 1e-6)) : Math.max(lo, Math.ceil(at * fps - 1e-6));
      if (g >= lo && g <= hi && d(g) <= reach && (sided === null || d(g) < d(sided))) sided = g;
    }
  }
  return side ? sided : best;
}

/** the longest a word is taken to last, for its caption (s) */
export const WORD_MAX = 1;

/** how far a typed edge reaches out to keep a word it holds whole (s): raea check's own reach for a clip's edge */
const LINE_REACH = 1.5;

/** the shortest clean range that's a pause, not two words touching (s) */
export const PAUSE = 0.1;

/** place(), in a pause when one is in reach: a point where two words touch is clean by the check's rule, but the render
 *  carries a breath of the word beyond, which a transcript of the cut hears (12-09: a take() cut's check heard "your" at
 *  a clip's start, the tail of "other's", and "this" after one's end, each with no caption) */
export function pause(at: number, ranges: number[][], fps: number, reach: number, side: -1 | 0 | 1 = 0): number | null {
  return place(at, ranges.filter(([a, b]) => b - a >= PAUSE), fps, reach, side) ?? place(at, ranges, fps, reach, side);
}

/** the nearest places on either side of `at`, for a refusal to name */
function nearest(at: number, ranges: number[][]): string {
  let before = -Infinity;
  let after = Infinity;
  for (const [a, b] of ranges) {
    if (a <= at && at <= b) return `${at.toFixed(2)}`;
    if (b < at) before = Math.max(before, b);
    if (a > at) after = Math.min(after, a);
  }
  const s = [Number.isFinite(before) ? before.toFixed(2) : "", Number.isFinite(after) ? after.toFixed(2) : ""].filter(Boolean);
  return s.length ? s.join(" or ") : "none";
}

/** A function that makes clips of the takes in `table`: take(name, from, to). `points` are the places
 *  `raea check TAKE... -o points.json` wrote, keyed by take name, for the takes whose own `points` aren't given. */
export function takes(table: Record<string, TakeSource>, points: Record<string, Places> = {}) {
  return function take(name: string, from: Edge, to: Edge, options: TakeOptions = {}): Take {
    const { fps = 30, reach = 0.8, tight = 0.25, lines = true } = options;
    const src = table[name] ?? table[name.replace(/\.[^.]+$/, "")];
    if (!src) {
      const names = Object.keys(table);
      throw new Error(`take("${name}"): no take of that name; the takes are ${names.slice(0, 12).join(", ")}${names.length > 12 ? ", ..." : ""}`);
    }
    const ws = heard(src);
    const own = src.points ?? points[name];
    const rough = !own || (!own.in.length && !own.out.length);
    const places = rough ? roughPlaces([...ws].sort((x, y) => x.start - y.start)) : own!;
    // a phrase's first word's start, or its last word's end (findPhrase works in whole units: milliseconds here)
    const ms = ws.map((w) => ({ text: w.text, from: Math.round(w.start * 1000), to: Math.round(w.end * 1000) }));
    const at = (e: Edge, edge: "start" | "end") => {
      if (typeof e === "number") {
        if (!Number.isFinite(e)) throw new RangeError(`take("${name}"): ${edge === "start" ? "from" : "to"} must be seconds or a phrase, got ${e}`);
        return Math.max(0, e);
      }
      try {
        return findPhrase(ms, e, { edge }) / 1000;
      } catch (err) {
        throw new Error(`take("${name}", ...): ${(err as Error).message.replace(/^word\(/, "the phrase (").replace("on the timeline", `in ${name}`)}`);
      }
    };
    const a = at(from, "start");
    const b = at(to, "end");
    if (!(b > a)) throw new RangeError(`take("${name}", ${JSON.stringify(from)}, ${JSON.stringify(to)}): it ends (${b.toFixed(2)} s) before it starts (${a.toFixed(2)} s)`);
    // a phrase's edge moves outward only, so its first and last words stay whole; seconds move to the nearest place
    // An answer can begin well before its first token. Keep that onset when a source
    // time or a phrase would start in the protected audio immediately before the word.
    const onset = places.protected?.find(([lo,hi]) => a > lo && a <= hi + 1/fps && ws.some(w => Math.abs(w.start-hi) <= 1/fps));
    let s = onset ? pause(onset[0], places.in, fps, reach, -1) : pause(a, places.in, fps, reach, typeof from === "string" ? -1 : 0);
    let e = pause(b, places.out, fps, reach, typeof to === "string" ? 1 : 0);
    // seconds moved to the nearest place never lose a word they hold (its middle inside them): a line's last word said
    // straight into another voice has no place before that voice, and the nearest was inside the line (12-14, a street
    // round: "She's a sassy lady." run into the host's "Hello" was cut to "She's a sassy"). Such an edge reaches out
    // past the other voice, or is refused as a phrase's is
    const timed = ws.map((w) => w.end - w.start > SPOKEN_WORD_MAX ? { ...w, end: w.start + WORD_MAX } : w);
    const mid = (w: { start: number; end: number }) => (w.start + w.end) / 2;
    const held = timed.filter((w) => mid(w) > a && mid(w) < b);
    const lostIn = typeof from === "number" && s !== null && held.some((w) => mid(w) * fps < s!);
    const lostOut = typeof to === "number" && e !== null && held.some((w) => mid(w) * fps >= e!);
    if (lostIn) s = pause(a, places.in, fps, LINE_REACH, -1);
    if (lostOut) e = pause(b, places.out, fps, LINE_REACH, 1);
    // a phrase's edge with no clean place on its outer side: the words there run on (two people talking over each other),
    // so it's refused with the choices, never moved inward over a word of the line asked for
    const where = (t: number, r: number[][], what: string, e: Edge, lost: boolean) =>
      lost
        ? `no clean place to ${what} within ${reach} s of ${t.toFixed(2)} s that keeps the words there whole, nor past them within ${LINE_REACH} s: they run on into more words; the nearest: ${nearest(t, r)} s. Give seconds a word earlier or later`
        : typeof e === "string"
        ? `no clean place to ${what} ${what === "start" ? "at or before" : "at or after"} "${e}" (${t.toFixed(2)} s) within ${reach} s, the words there run on; the nearest: ${nearest(t, r)} s. Start or end the line a word earlier or later, or give those seconds`
        : `no clean place to ${what} within ${reach} s of ${t.toFixed(2)} s; the nearest: ${nearest(t, r)} s`;
    // a refusal, said as take() says each: its take's name, then why
    const refuse = (why: string) => new Error(`take("${name}"): ${why}`);
    if (s === null) throw refuse(where(a, places.in, "start", from, lostIn));
    if (e === null) throw refuse(where(b, places.out, "end", to, lostOut));
    if (e <= s) throw new RangeError(`take("${name}"): its edges met at ${(s / fps).toFixed(2)} s once moved off the words; give it a longer span`);
    // whole lines (B157): an edge that ends a line short, its speaker running straight on, or opens on a sentence's tail
    // moves to the nearest place a line ends or starts whole, by the sound rule's own reading of lines (heard.ts). A
    // street round: edges typed a word off ("entire" | "year?") played "Oh my | year. | That sounds" where host and
    // guest overlapped, and the sound check failed each join
    if (lines) {
      const whole = wholeLine(timed, s, e, places, fps, a, b, typeof from === "string", typeof to === "string");
      if (typeof whole === "string") throw refuse(whole);
      [s, e] = whole;
    }
    // A wider pause must not reintroduce an abandoned word that the requested start excluded.
    const extra = timed.find(w => interrupted(w.text) && w.end <= a && mid(w) * fps >= s!);
    if (extra) throw refuse(`moving the start back would include the interrupted word "${extra.text}". Start in the pause before the restart or include the whole exchange.`);
    const whole: [number, number][] = [[s, e]];
    const spans = tight === false ? whole : tightParts(timed, s, e, places, fps, tight, !rough);
    const parts: Part[] = [];
    let length = 0;
    for (const [x, y] of spans) {
      parts.push({ startFrom: x, endAt: y, frames: y - x, at: length });
      length += y - x;
    }
    // each word in the part its middle plays in, on the clip's own frames
    const words: TimelineWord[] = [];
    for (const w of timed) {
      const center = mid(w) * fps;
      const p = parts.find((p) => center >= p.startFrom && center < p.endAt);
      if (!p) continue;
      const captionEnd = Math.min(w.end, w.start + WORD_MAX);
      words.push({ text: w.text, from: p.at + Math.max(0, Math.round(w.start * fps) - p.startFrom), to: p.at + Math.min(p.frames, Math.round(captionEnd * fps) - p.startFrom) });
    }
    const first = parts[0].startFrom;
    const last = parts[parts.length - 1].endAt;
    return { name, src: src.src, startFrom: first, endAt: last, frames: length, parts, words, seconds: [first / fps, last / fps], rough };
  };
}

/** the nearest whole line's edges around [s, e) (frames), or why there's none: an out place where the clip's last word
 *  ends its line (heard.ts cutLine), an in place where its first word isn't a sentence's tail (tailOpen), within
 *  LINE_REACH of the edge asked for (`a`, `b`, s); a phrase's edge only moves outward */
function wholeLine(ws: { text: string; start: number; end: number }[], s: number, e: number, places: Places, fps: number, a: number, b: number, inPhrase: boolean, outPhrase: boolean): [number, number] | string {
  const words = [...ws].sort((x, y) => x.start - y.start);
  const near = (t: number, at: number, phrase: boolean, side: 1 | -1) => Math.abs(t - at) <= LINE_REACH && (!phrase || (t - at) * side >= -1e-6);
  const tail = tailOpen(words, s / fps, e / fps);
  if (tail) {
    // each sentence's start in reach (the word after a sentence's end, a filler, or a second's pause), and the last in
    // place at or before it that opens the line whole: the nearest, the sentence begun before or the one after
    const starts = words.filter((w, i) => i > 0 && (ENDS.test(words[i - 1].text.trim()) || isFiller(words[i - 1].text) || w.start - words[i - 1].end > 1) && w.start * fps < e && near(w.start, a, inPhrase, -1));
    const found = starts
      .map((w) => place(w.start, places.in.filter(([lo]) => lo <= w.start), fps, LINE_REACH, -1))
      .filter((f): f is number => f !== null && f < e && near(f / fps, a, inPhrase, -1) && !tailOpen(words, f / fps, e / fps))
      .sort((x, y) => Math.abs(x / fps - a) - Math.abs(y / fps - a))[0];
    const said = tail.tail.map((w) => w.text.trim()).join(" ");
    if (found === undefined) return `it would open on "${said}" (${tail.tail[0].start.toFixed(2)} s), the end of a sentence begun before it, and no place within ${LINE_REACH} s of ${a.toFixed(2)} s starts a line whole: another voice runs over it. Start it a sentence earlier or later, or take another line`;
    s = found;
  }
  const cut = cutLine(words, s / fps, e / fps);
  if (cut) {
    // each sentence's end in reach, and the first out place at or after it that leaves the line whole: the line the clip
    // is in finished first, else ended a sentence earlier
    const ends = words.filter((w) => ENDS.test(w.text.trim()) && w.end * fps > s && near(w.end, b, outPhrase, 1));
    const found = ends
      .map((w) => place(w.end, places.out.filter(([, hi]) => hi >= w.end), fps, LINE_REACH, 1))
      .filter((f): f is number => f !== null && f > s && near(f / fps, b, outPhrase, 1) && !cutLine(words, s / fps, f / fps))
      .sort((x, y) => Number(x < e) - Number(y < e) || Math.abs(x / fps - b) - Math.abs(y / fps - b))[0];
    if (found === undefined) return `it would end the line short on "${cut.last.text.trim()}" (${cut.last.end.toFixed(2)} s), its speaker running straight on with "${cut.after.text.trim()}", and no place within ${LINE_REACH} s of ${b.toFixed(2)} s ends a line whole: another voice runs over it. End it a sentence earlier or later, or take another line`;
    e = found;
  }
  return e > s ? [s, e] : `its edges met at ${(s / fps).toFixed(2)} s once moved to whole lines; give it a longer span`;
}

export interface ClipProps extends Omit<VideoProps, "src" | "startFrom" | "endAt" | "trimBefore" | "trimAfter"> {
  /** the clip, from take() */
  of: Take;
  /** how far each part after a jump is punched in (1.08): the take's skip reads as a cut, not a glitch; 1 for none */
  punch?: number;
  /** what goes over it (its <Captions>, titles): their useWords and <Captions> read the clip's words */
  children?: ReactNode;
}

/** the fade at each join of a clip's parts (s): long enough that a join never clicks, too short to hear as a fade */
const JOIN_FADE = 0.012;

/** A take's clip, playing from its frame 0: the video filling the frame (style overrides it), its parts joined with a
 *  12 ms fade and every other part after a jump punched in, and its words given to what's inside, so a <Captions>
 *  there needs nothing passed. It draws nothing else. */
export function Clip({ of, children, style, punch = 1.08, fadeIn, fadeOut, ...video }: ClipProps) {
  const { origin } = useLocalTime("Clip");
  const words = of.words.map((w) => ({ text: w.text, from: w.from + origin, to: w.to + origin }));
  const parts = of.parts?.length ? of.parts : [{ startFrom: of.startFrom, endAt: of.endAt, frames: of.frames, at: 0 }];
  const last = parts.length - 1;
  const look = (i: number): CSSProperties => {
    const base: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style };
    if (i % 2 === 0 || punch === 1) return base;
    const scale = `scale(${punch})`;
    return { ...base, transform: base.transform ? `${base.transform} ${scale}` : scale, transformOrigin: base.transformOrigin ?? "50% 38%" };
  };
  return (
    <ClipWordsContext.Provider value={words}>
      {parts.length === 1 ? (
        <Video src={of.src} startFrom={parts[0].startFrom} endAt={parts[0].endAt} fadeIn={fadeIn} fadeOut={fadeOut} style={look(0)} {...video} />
      ) : (
        parts.map((p, i) => (
          <Sequence key={i} from={p.at} durationInFrames={p.frames} layout="none" name={`${of.name} part ${i + 1}`}>
            <Video src={of.src} startFrom={p.startFrom} endAt={p.endAt} fadeIn={i === 0 ? fadeIn : JOIN_FADE} fadeOut={i === last ? fadeOut : JOIN_FADE} style={look(i)} {...video} />
          </Sequence>
        ))
      )}
      {children}
    </ClipWordsContext.Provider>
  );
}
