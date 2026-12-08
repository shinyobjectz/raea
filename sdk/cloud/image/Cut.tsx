// components/Cut.tsx: a whole cut composed from its moments. The agent says, per moment, WHAT is on screen (the speaker,
// two people, the product, a cutaway, a screen, the wide, the end card) and which take is heard; this lays each one out
// with <Shot>, places the product clear of faces, keeps the speaker talking under a cutaway, captions every word in the
// brand's style (on the seam of a split, at the bottom otherwise), holds the hook in <Title> at the top, and
// ends on the brand's <EndCard>. Every cut of a project then looks the same, and nothing is placed by a typed number.
// Put there by the box's prep beside Shot.tsx.
//
//   <Cut said={words} keys={["the product"]} hook="Do you know her this well?" bed={bed} moments={[
//     { show: "speaker", src: "footage/A.mp4", startFrom: 30, endAt: 120, who: "right" },
//     { show: "two", src: "footage/A.mp4", startFrom: 400, endAt: 520 },
//     { show: "broll", src: "footage/A.mp4", startFrom: 520, endAt: 610, asset: "footage/B.mp4", assetFrom: 300 },
//     { show: "product", src: "footage/A.mp4", startFrom: 900, endAt: 1010, asset: "media/product.png" },
//     { show: "end", src: "footage/H.mp4", startFrom: 0, endAt: 90, cta: "Get yours today", offer: "20% off" },
//   ]} />
//
// A moment lasts its take's span (endAt - startFrom), or `frames` when it has no take. `said` is the cut's words in its
// own frames, as `raea cut` gives them for these spans in this order.
//
// The composition's length is cutFrames(moments, words, fps), never spans() of moments built afresh: <Cut> draws each
// take with its edges moved off words (clearEdges, which saidOf calls), and a length counted before that ends the cut
// where the last take's end was typed, inside its word.
//   <Composition ... durationInFrames={cutFrames(build(id), WORDS, fps)} />
import { Audio, Sequence, useCurrentFrame, useVideoConfig } from "raea";
import EndCard from "./EndCard";
import Said from "./Said";
import Shot, { facesOn, type Layout } from "./Shot";
import Title from "./Title";
// each take's places to start and end a clip, by the render check's own rule (prep's `raea check footage/T.mp4 -o
// footage/T.points.json`, gathered here; {} until they're made)
import points from "./points.json";
import { place, type Places } from "./places";

type Who = number | string;
type Word = { text: string; from: number; to: number };

export type Moment = {
  /** what's on screen: the speaker, two people (a split), the product (an insert), a cutaway, a screen (a stack), the
   *  whole wide take, or the end card */
  show: "speaker" | "two" | "product" | "broll" | "screen" | "wide" | "end";
  /** the take heard (and seen, but for a cutaway, a screen's top and the end card), and its span in the edit's frames */
  src?: string;
  startFrom?: number;
  endAt?: number;
  /** the length when there's no take (an end card alone) */
  frames?: number;
  /** who's framed (Shot's `who`), and a split's two (Shot's `pair`) */
  who?: Who;
  pair?: [Who, Who];
  /** the product picture, the cutaway's take or the screen, and where its video starts */
  asset?: string;
  assetFrom?: number;
  /** the product picture's width over its height */
  aspect?: number;
  /** the clip's level change in dB (cuts.ts's gainDb) and how far it's punched in (cuts.ts's punchIn(i): a jump cut
   *  reframes) */
  gainDb?: number;
  punchIn?: number;
  /** the end card's CTA (the brief's words) and offer */
  cta?: string;
  offer?: string;
};

type Props = {
  moments: Moment[];
  /** the cut's words, in its frames; no captions without them */
  said?: readonly Word[];
  /** key words the captions light (Said's `keys`) */
  keys?: string[];
  /** emoji by word (Said's `emoji`); none unless named */
  emoji?: Record<string, string>;
  /** the hook, held in <Title> at the top over the first `hookFrames` (until the first sentence ends, 2 s at most);
   *  the captions run under it at the bottom, so no word goes uncaptioned */
  hook?: string;
  hookFrames?: number;
  /** the music bed under the whole cut (the generate tool's), at BED_DB with fades: never a typed level */
  bed?: string;
};

/** the bed's level: about 16 dB under the voices once <Mix> masters the cut, inside the check's 12-20 dB (12-05: beds
 *  typed at volume 0.07 or gainDb -21 sat 28-30 dB under, and the check heard no music) */
export const BED_DB = -10;

const LAYOUT: Record<Exclude<Moment["show"], "end">, Layout> = { speaker: "face", two: "split", product: "insert", broll: "broll", screen: "stack", wide: "fit" };

/** each moment's first frame on the cut and its length */
export function spans(ms: Moment[]): { from: number; len: number }[] {
  let at = 0;
  return ms.map((m) => {
    const len = Math.max(1, m.src && m.endAt !== undefined ? m.endAt - (m.startFrom ?? 0) : (m.frames ?? 60));
    const s = { from: at, len };
    at += len;
    return s;
  });
}

type Timed = { text: string; start_ms: number; end_ms: number };

/** a take's edge (seconds in the take) moved off any word it would cut: an edge inside a word, or within 60 ms of one's
 *  first or last sound, goes to the nearer side of that word, in the pause beside it (half the pause, 120 ms at most).
 *  `start` says which edge: a start just before a word's first sound keeps the word; an end just after its last keeps it. */
export function clear(at: number, ws: readonly Timed[], start: boolean): number {
  const t = ws.map((w) => ({ a: w.start_ms / 1000, b: w.end_ms / 1000 }));
  for (let i = 0; i < t.length; i++) {
    const { a, b } = t[i];
    const before = Math.min(0.12, (a - (t[i - 1]?.b ?? a - 0.24)) / 2);
    const after = Math.min(0.12, ((t[i + 1]?.a ?? b + 0.24) - b) / 2);
    if (at > a && at < b) return at - a < b - at ? a - before : b + after;
    if (start && at >= a - 0.06 && at <= a) return a - before;
    if (!start && at >= b && at <= b + 0.06) return b + after;
  }
  return at;
}

/** the moments' heard takes with their edges off words (clear), in place, so spans() and <Cut> see the same edges: a span
 *  typed from a plan's in and out points (12-05: six cuts' starts landed inside "Alright," "I'm" and "Um") is moved, a
 *  span raea cut gave is already clear and stays */
export function clearEdges(ms: Moment[], words: Record<string, readonly Timed[]>, fps: number): Moment[] {
  for (const m of ms) {
    if (!m.src || m.endAt === undefined) continue;
    const ws = words[m.src.split("/").pop()!.replace(/\.[^.]+$/, "")];
    if (!ws?.length) continue;
    const p = (points as Record<string, Places>)[m.src.split("/").pop()!.replace(/\.[^.]+$/, "")];
    const s0 = (m.startFrom ?? 0) / fps;
    const e0 = m.endAt / fps;
    const a = Math.max(0, place(s0, p, true, fps) ?? Math.round(clear(s0, ws, true) * fps));
    const b = place(e0, p, false, fps) ?? Math.round(clear(e0, ws, false) * fps);
    if (b - a >= 1) Object.assign(m, { startFrom: a, endAt: b });
  }
  return ms;
}

/** the cut's length in frames as <Cut> draws it: its moments' spans after their edges are moved off words (clearEdges,
 *  in place). The composition's durationInFrames. 12-08, round 81: Body Shop's reaction cut counted its length from the
 *  moments as typed, while saidOf moved its last take's end from 4.67 s to 5.10 s (past "off"): the cut ended inside
 *  "off", and the stills check sent it back over and over in both its runs (about 6 minutes) until the agent found why */
export function cutFrames(ms: Moment[], words: Record<string, readonly Timed[]>, fps: number): number {
  const sp = spans(clearEdges(ms, words, fps));
  return sp.length ? sp[sp.length - 1].from + sp[sp.length - 1].len : 1;
}

/** the cut's words in its frames, from each heard take's words (footage/NAME.words.json, by the take's name): the words
 *  each moment's span says, in the moments' order. Call it before spans(): it moves each take's edges off words first
 *  (clearEdges, in place), so no word is cut in two; a word still cut off by a span's edge is left out */
export function saidOf(ms: Moment[], words: Record<string, readonly Timed[]>, fps: number): Word[] {
  clearEdges(ms, words, fps);
  const out: Word[] = [];
  const sp = spans(ms);
  ms.forEach((m, i) => {
    if (!m.src) return;
    const ws = words[m.src.split("/").pop()!.replace(/\.[^.]+$/, "")] ?? [];
    const a = (m.startFrom ?? 0) / fps;
    const b = a + sp[i].len / fps;
    for (const w of ws) {
      const s = w.start_ms / 1000;
      const e = w.end_ms / 1000;
      if (s >= a - 0.02 && e <= b + 0.05) out.push({ text: w.text, from: sp[i].from + Math.max(0, Math.round((s - a) * fps)), to: sp[i].from + Math.min(sp[i].len, Math.round((e - a) * fps)) });
    }
  });
  return out;
}

/** cuts.ts's clips as moments, in order: each one the speaker (or `show` for clip i), its span in the edit's frames as
 *  cuts.ts counts them, its gainDb, and a jump cut punched in every other time (cuts.ts's punchIn). Change a moment's
 *  show, who or asset after; the timing stays raea cut's. */
export function fromCuts(
  cuts: readonly { src: string; from: number; to: number; gainDb?: number; jump?: boolean; kind?: string }[],
  fps: number,
  punchIn?: (i: number) => number,
  show?: (i: number) => Partial<Moment> | undefined,
): Moment[] {
  return cuts.map((c, i) => {
    const s = Math.round(c.from * fps);
    const len = Math.max(1, Math.round((c.to - c.from) * fps));
    const k = punchIn ? punchIn(i) : 1;
    return { show: "speaker", src: c.src, startFrom: s, endAt: s + len, ...(c.gainDb ? { gainDb: c.gainDb } : {}), ...(k !== 1 ? { punchIn: k } : {}), ...(show?.(i) ?? {}) } as Moment;
  });
}

/** the captions' band for what's on screen: over a split's or a stack's seam, else at the bottom */
const bandOf = (m?: Moment) => (m && (m.show === "two" || m.show === "screen") ? "center" : "bottom");

export default function Cut({ moments, said, keys, emoji, hook, hookFrames, bed }: Props) {
  const f = useCurrentFrame();
  const sp = spans(moments);
  const now = sp.findIndex((s) => f >= s.from && f < s.from + s.len);
  // the hook holds until the first sentence is said (2 s at most), unless told
  const firstEnd = said?.find((w) => /[.?!]$/.test(w.text))?.to;
  const hookLen = hookFrames ?? Math.min(60, firstEnd ?? 60);
  const showHook = !!hook && f < hookLen;
  // the hook keeps off the faces of the shots under it (framed as one speaker: a split or a stack's faces aren't these)
  const { width: W, height: H, fps } = useVideoConfig();
  const hookFaces = showHook
    ? moments.flatMap((m, i) => (sp[i].from < hookLen && m.src && (m.show === "speaker" || m.show === "wide" || m.show === "product") ? facesOn(m.src, m.startFrom, m.endAt, m.who, W, H, fps) : []))
    : [];
  return (
    <>
      {moments.map((m, i) => (
        <Sequence key={i} from={sp[i].from} durationInFrames={sp[i].len} name={`${m.show} ${i + 1}`}>
          {m.show === "end" ? (
            <>
              <EndCard cta={m.cta ?? ""} offer={m.offer} asset={m.asset} />
              {m.src ? <Audio src={m.src} startFrom={m.startFrom} endAt={m.endAt} gainDb={m.gainDb} /> : null}
            </>
          ) : m.src ? (
            <Shot layout={LAYOUT[m.show]} src={m.src} startFrom={m.startFrom} endAt={m.endAt} who={m.who} pair={m.pair} asset={m.asset} assetFrom={m.assetFrom} aspect={m.aspect} gainDb={m.gainDb} punchIn={m.punchIn} />
          ) : null}
        </Sequence>
      ))}
      {bed ? <Audio src={bed} gainDb={BED_DB} fadeIn={0.3} fadeOut={1} /> : null}
      {showHook ? <Title region="top" faces={hookFaces}>{hook}</Title> : null}
      {said?.length ? <Said said={said} keys={keys} emoji={emoji} region={bandOf(moments[now])} /> : null}
    </>
  );
}
