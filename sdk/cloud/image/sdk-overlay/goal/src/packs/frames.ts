// The frames pack (docs/goal.feature MK37; the box's frames check of 11-25): what an export's pictures get wrong that a
// viewer sees at once, measured (Shane: "it cuts out faces all the time and also does split frame shots when they make
// no sense", "it makes text too small on some things, we should have a text/glyph readability check").
//
//   text: each text the render's manifest shows, its font size in pixels of a 1080-wide frame: under 40 px is an error
//     (no one reads it on a phone), under 48 px a warning.
//   faces: frames two a second through the scene reader (raea cloud's farm). A face of a person in the shot (5% of the
//     frame's height or more) touching an edge or a split screen's seam: a second or more is an error, shorter a
//     warning. The reader takes a hand or a bag at the edge for a face now and then (12-05, run 28: client E's "face cut by
//     the left edge" was a hand at 0.79 then 0.65, where the people in the shot read 0.92 and over), so a run it's less
//     than FACE_SURE sure of, and smaller than FACE_LIKE of the other faces in its frames, is a warning, never an error
//     (the hand was 0.64 of the faces beside it; client B's interviewer, cut by the edge at 0.74 and 0.61, was 0.98 of
//     them, and stays an error). A split screen with a face in one half only is a warning.
//   A face at the edge that's meant (someone walking out of shot) is said, with its reason, in OUT.despite.txt beside
//   the video: its findings are then warnings.
import { existsSync, readFileSync } from "node:fs"
import { check, found } from "raea/check"
import { footageIn, type FileFacts } from "../facts.ts"
import { RATE, stem, type Faces } from "../media.ts"
import { quote } from "../text.ts"

/** a face this share of the frame's height or more is someone in the shot, not a passer-by far behind */
export const FACE_MIN = 0.05
/** a cut face is an error only when the reader is this sure, over its run, that it's a face (a face's score; 1 when the
 *  reader gives none) */
export const FACE_SURE = 0.8
/** a doubtful face at least this share of the height of the other faces in its frame is taken as a face all the same */
export const FACE_LIKE = 0.75
/** a face at the top edge whose box is still this tall for its width has only lost its forehead (a close-up's usual
 *  framing): the reader's whole face is 1.4 times as tall as wide, and its eyes sit about 40% down it, so a box under
 *  0.9 has lost more than a third and the eyes with it (12-05, run 35: client D's speaker at the top edge read 1.05-1.07,
 *  eyes, mouth and chin all in the picture, and was an error) */
export const TOP_KEEPS = 0.9
/** a face at a side edge is cut when more than this share of its box is past the edge: the reader's box runs past the
 *  face on each side, and the eyes sit about 30% in from each side, so less is a cheek or the box's margin (12-05, run 39:
 *  client B's interviewer at the left edge, 2-5 px of a 65-75 px box past it, both eyes, mouth and chin in the picture,
 *  was an error) */
export const SIDE_OUT = 0.15
/** a box a reader holds to the frame (flush with the edge, nothing past it): one this narrow for its height has lost more
 *  than SIDE_OUT (the reader's whole faces read 0.62-0.80 wide for their height) */
export const SIDE_KEEPS = 0.55
/** which side edge cuts a face's box, if one does */
export function sideCut(x: number, fw: number, fh: number, w: number): "the left edge" | "the right edge" | null {
  for (const [by, past, flush] of [["the left edge", -x, x <= 1], ["the right edge", x + fw - w, x + fw >= w - 1]] as const) {
    if (!flush) continue
    if (past > 1 ? past / fw > SIDE_OUT : fw / fh < SIDE_KEEPS) return by
  }
  return null
}
/** least font sizes, in pixels of a frame 1080 wide (its shorter side): the Direct Response skill's table */
export const TEXT_ERROR = 40
export const TEXT_WARN = 48

export type Finding = { level: "error" | "warn"; kind: "face-cut" | "split" | "text-small" | "text-over"; at: number | null; until?: number; says: string }
type Split = { axis: "h" | "v"; at: number }

/** a frame's split-screen seams: lone lines in its middle 60% (a bar's two edges close together are a caption's box, a
 *  badge or a letterbox, not a seam) */
export function splitsOf(fr: NonNullable<Faces>): Split[] {
  const out: Split[] = []
  for (const axis of ["h", "v"] as const) {
    const dim = axis === "h" ? fr.h : fr.w
    const at = [...new Set((fr.seams ?? []).filter((x) => x[0] === axis).map((x) => x[1]))].sort((a, b) => a - b)
    const lines = at.filter((y, i) => i === 0 || y - at[i - 1] > 4)
    for (const y of lines) {
      const bar = lines.some((o) => o !== y && Math.abs(o - y) < dim * 0.15)
      if (!bar && y > dim * 0.2 && y < dim * 0.8) out.push({ axis, at: y })
    }
  }
  return out
}

const near = (a: Split, b: Split) => a.axis === b.axis && Math.abs(a.at - b.at) <= 6
const big = (fr: NonNullable<Faces>) => fr.faces.filter((f) => f[3] >= fr.h * FACE_MIN)

/** what cuts a face in a frame (an edge of the frame, or a split screen's seam), with how sure the reader is it's a face */
function cutBy(fr: NonNullable<Faces>, splits: Split[]): { by: string; score: number; like: number | null } | null {
  const faces = big(fr)
  for (const [x, y, fw, fh, s] of faces) {
    const score = Number.isFinite(s) ? s : 1
    const side = sideCut(x, fw, fh, fr.w)
    const by =
      side ? side
      : x <= 1 || x + fw >= fr.w - 1 ? null
      : y <= 1 && fh / fw < TOP_KEEPS ? "the top edge"
      : y + fh >= fr.h - 1 ? "the bottom edge"
      : splits.some((sp) => {
          const [a, b] = sp.axis === "h" ? [y, y + fh] : [x, x + fw]
          return (a < sp.at - 2 && b > sp.at + 2) || Math.abs(b - sp.at) <= 3 || Math.abs(a - sp.at) <= 3
        }) ? "the split screen's seam"
      : null
    if (!by) continue
    // its height against the middle of the other faces' heights (null with no other face to go by)
    const others = faces.filter((f) => f[0] !== x || f[1] !== y).map((f) => f[3]).sort((a, b) => a - b)
    const like = others.length ? fh / others[Math.floor(others.length / 2)] : null
    return { by, score, like }
  }
  return null
}

/** runs of the same thing in consecutive frames, as [from, to) in frames */
function runs<T>(xs: (T | null)[], same: (a: T, b: T) => boolean = (a, b) => a === b): [number, number, T][] {
  const out: [number, number, T][] = []
  for (let i = 0; i < xs.length; ) {
    const x = xs[i]
    if (x === null) {
      i++
      continue
    }
    let j = i + 1
    while (j < xs.length && xs[j] !== null && same(x, xs[j] as T)) j++
    out.push([i, j, x])
    i = j
  }
  return out
}

/** faces cut by the frame's edges or a split screen's seam (a second or more an error, shorter a warning), and split
 *  screens that hold one person (a split is for two things at once) */
export function cutFaces(frames: Faces[], rate = RATE): Finding[] {
  const raw = frames.map((fr) => (fr ? splitsOf(fr) : []))
  // a seam held for a second or more: a split screen; a line for a frame is a cut or a flash
  const held = raw.map((ss, i) => ss.filter((s) => (raw[i - 1] ?? []).some((o) => near(s, o)) || (raw[i + 1] ?? []).some((o) => near(s, o))))
  const out: Finding[] = []
  const hits = frames.map((fr, i) => (fr ? cutBy(fr, held[i]) : null))
  for (const [i, j, { by }] of runs(hits, (a, b) => a.by === b.by)) {
    const from = i / rate
    const to = j / rate
    const sure = hits.slice(i, j).reduce((n, h) => n + (h?.score ?? 0), 0) / (j - i)
    const likes = hits.slice(i, j).map((h) => h?.like).filter((l): l is number => l != null)
    const like = likes.length ? likes.reduce((n, l) => n + l, 0) / likes.length : null
    const doubt = sure < FACE_SURE && (like === null || like < FACE_LIKE) ? ` (the reader is ${Math.round(sure * 100)}% sure it's a face: look)` : ""
    out.push({ level: to - from >= 1 && !doubt ? "error" : "warn", kind: "face-cut", at: from, until: to, says: `a face${doubt} is cut by ${by} from ${from.toFixed(1)} s to ${to.toFixed(1)} s: reframe on the person (both eyes, mouth and chin inside the picture)${by.includes("seam") ? ", or cut between two singles" : " or cut away"}` })
  }
  const split = held.map((ss) => ss[0] ?? null)
  for (const [i, j, sp] of runs(split, near)) {
    if (j - i < 2) continue
    // whose face is on each side of the seam, frame by frame
    let one = 0
    let any = 0
    for (let k = i; k < j; k++) {
      const fr = frames[k]
      if (!fr) continue
      const sides = new Set(big(fr).map(([x, y, fw, fh]) => ((sp.axis === "h" ? y + fh / 2 : x + fw / 2) < sp.at ? 0 : 1)))
      if (sides.size) any++
      if (sides.size === 1) one++
    }
    const from = i / rate
    const to = j / rate
    const where = sp.axis === "h" ? "top and bottom" : "side by side"
    if (any && one * 2 > any) out.push({ level: "warn", kind: "split", at: from, until: to, says: `a split screen (${where}) from ${from.toFixed(1)} s to ${to.toFixed(1)} s shows a face in only one half: split only for two things at once (two people reacting, a face and the product), else cut between singles` })
  }
  return out
}

/** a reported size this many times under what its letters' width says is a misreading (a real 16 px line is about 16
 *  px by its letters too) */
const INK_OVER = 2.5
/** the text's size as its drawn letters' width says (ink width times lines over its letters at 0.55 em each), or 0 when
 *  the manifest has no letters' box */
export function inkSize(t: any, text: string): number {
  const w = Array.isArray(t?.ink) ? Number(t.ink[2]) : NaN
  const lines = Math.max(1, Number(t?.lines) || 1)
  const n = text.replace(/\s+/g, " ").length
  return Number.isFinite(w) && w > 0 && n > 0 ? (w * lines) / (n * 0.55) : 0
}

/** texts under the size floor, from a render manifest: each text once, at its first frame */
export function smallText(manifest: any): Finding[] {
  const w = Number(manifest?.width) || 1080
  const h = Number(manifest?.height) || 1920
  const fps = Number(manifest?.fps) || 30
  const scale = 1080 / Math.min(w, h)
  const seen = new Map<string, { at: number; px: number }>()
  for (const fr of (manifest?.frames ?? []) as any[]) {
    for (const t of (fr?.text ?? []) as any[]) {
      const text = String(t?.text ?? "").trim()
      if (!text || (t?.opacity ?? 1) <= 0.05) continue
      // a text whose words are all drawn in other colours than its line's owner (inks, none its colour) is set in an
      // element of its own inside that owner (an inline-block pill in a card): its size is the owner's, not the words',
      // so it says nothing of how big they are (12-07, round 53: an 84 px wordmark in a pill read "16 px", the card's,
      // and held a finished motion cut through four sends back). Its words' size isn't in this manifest: not judged
      if (Array.isArray(t?.inks) && t.inks.length > 0 && !t.inks.includes(t?.color)) continue
      // a size its own letters can't have been drawn at isn't the text's: its letters' width over its lines, at an
      // average letter of 0.55 em, makes it far bigger (12-09, round 103: client D's five 64 px hooks, two lines 727 px wide,
      // read "16 px", CSS's default, in two renders and 64 in the next render of the same files; the five ERRORs went to
      // sign-off and cost a render after it). Its size isn't known then: not judged
      if (inkSize(t, text) > Number(t?.size) * INK_OVER) continue
      const px = Number(t?.size) * scale
      if (!Number.isFinite(px) || px <= 0) continue
      const was = seen.get(text)
      if (!was || px > was.px) seen.set(text, { at: was?.at ?? Number(fr?.frame ?? 0) / fps, px })
    }
  }
  const out: Finding[] = []
  for (const [text, { at, px }] of seen) {
    const q = `"${quote(text, 40)}"`
    if (px < TEXT_ERROR) out.push({ level: "error", kind: "text-small", at, says: `${q} is ${px.toFixed(0)} px (in a 1080-wide frame): under ${TEXT_ERROR} px no one reads it on a phone. Make it bigger, or cut words so it fits bigger` })
    else if (px < TEXT_WARN) out.push({ level: "warn", kind: "text-small", at, says: `${q} is ${px.toFixed(0)} px: small for anything but a badge or small print (captions 52 px, hooks 64 px)` })
  }
  return out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
}

/** why a face at the edge is meant, from OUT.despite.txt beside the video */
export const despite = (abs: string) => {
  const p = `${stem(abs)}.despite.txt`
  return existsSync(p) ? readFileSync(p, "utf8").trim().slice(0, 200) : ""
}

export default check<FileFacts>(
  { id: "frames", text: "no face cut by the frame or a split screen's seam, no text too small to read", over: "file", at: ["render", "publish", "done"], needs: ["scene"] },
  async (f) => {
    if (!f.made || f.kind !== "video") return
    const say = (x: Finding) => found({ level: x.level, says: x.says, seconds: x.at === null ? undefined : x.until === undefined ? x.at : [x.at, x.until] })
    if (f.manifest) for (const x of smallText(f.manifest)) say(x)
    // the text's sizes are said even where the faces wait for a scene reader; a render with no footage has no faces
    if (!footageIn(f.manifest)) return
    const why = despite(f.abs)
    for (const x of cutFaces((await f.scene()).faces, RATE)) say(why && x.kind === "face-cut" ? { ...x, level: "warn", says: `${x.says} (despite: ${why})` } : x)
  },
)
