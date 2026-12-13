// The timeline as the composition's structure (docs/editing.feature, E3): each <Sequence> is a clip at the span its
// `from` and `durationInFrames` give it (nested ones inside their parent's time), and moving, trimming, splitting or
// deleting a clip on the strip edits that element in the working file. A composition with <Ad> has its parts instead
// (parts.ts); this is every other composition's.
//
// Clips are named by their place among the file's elements (jsx.ts elements()). Edits are a list of operations, each on
// the clips as the operations before it left them: a split makes a clip, a delete takes one away, and the strip always
// has the list as it stands (POST /host/parts with `ops`).
import path from "node:path"
import ts from "typescript"
import { BLEND_KINDS, chromaError, maskError, type Blend, type ChromaKey, type Mask } from "../../../sdk/video/src/cutout.ts"
import { ADJUST_KINDS, adjustError, type Adjust } from "../../../sdk/video/src/adjust.ts"
import { attrsOf, elements, importing, numberProp, parse, tagName, tagNode, walk, type Jsx } from "./jsx.ts"

/** A sequence's still placement: its <Nudge>'s props. `crop` is left, top, right, bottom; a mask, a blend and a
 *  chroma key as sdk/video cutout.ts has them (TL7f), and its own Adjust as adjust.ts has it (TL7g). */
export interface SeqLook {
  x?: number
  y?: number
  scale?: number
  rotate?: number
  opacity?: number
  mirror?: boolean
  crop?: [number, number, number, number]
  mask?: Mask
  blend?: Blend
  chroma?: ChromaKey
  adjust?: Adjust
}
// a mask's and a key's values, in the order they are written
const MASK_KEYS = ["kind", "x", "y", "w", "h", "rotate", "feather", "round", "invert"] as const
const KEY_KEYS = ["color", "strength", "shadow"] as const
/** The files a composition plays as footage, shows as a still or plays as sound (TL3j). */
export const MEDIA_FILE = { video: /\.(mp4|mov|webm|m4v)$/i, image: /\.(png|jpe?g|webp|gif|avif)$/i, audio: /\.(wav|mp3|aac|m4a|flac|ogg)$/i } as const
const STILL = ["x", "y", "scale", "rotate", "opacity"] as const
const PLAIN: Record<(typeof STILL)[number], number> = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }

export type SeqOp =
  /** its new span, in the composition's frames (from its start to its end) */
  | { op: "move"; i: number; from: number; to: number }
  /** written twice, meeting at `at` (the composition's frames) */
  | { op: "split"; i: number; at: number }
  | { op: "delete"; i: number }
  /** its keyed properties as they now stand: written whole as its <Nudge keys> (raea docs/timeline.feature TL5d) */
  | { op: "keys"; i: number; keys: SeqKeys }
  /** the footage it holds played at `speed` (its media's playbackRate), its length following (TL6a) */
  | { op: "speed"; i: number; speed: number }
  /** the footage it holds played by a speed curve ([place 0 to 1, speed] points) over `source` frames of it, the
   *  sequence `frames` long; null takes the curve off (TL6b) */
  | { op: "curve"; i: number; curve: [number, number][] | null; source: number; frames: number }
  /** its still placement as it now stands: its <Nudge>'s props, a prop at its plain value taken off (TL3h) */
  | { op: "nudge"; i: number; look: SeqLook }
  /** a text sequence's words (TL7c) */
  | { op: "words"; i: number; text: string }
  /** words put on the picture from `at` for `frames`: a new sequence after the composition's last (TL7c) */
  | { op: "text"; at: number; frames: number; text: string; /** how the words are drawn: where they stand and their CSS (the timeline's text styles) */ style?: { place: "top" | "center" | "bottom"; style: Record<string, string | number> } }
  /** an effect put on the picture from `at` for `frames`: a new sequence holding an <Effect>, after the last (TL7b) */
  | { op: "effect"; at: number; frames: number; kind: string; amount: number; /** a plugin's effect: the parts that draw it, each [filter function, value at 0, value at 1, unit?] */ parts?: [string, number, number, string?][] }
  /** a recording put on the timeline from `at` for `frames`: a new sequence holding an <Audio> of the file (TL8b), by
   *  its path in the composition's media folder, written as staticFile("…") (media-in.ts copies a recording made on
   *  this computer in first: the code never names a place on one computer, which would break on another and say whose it is) */
  | { op: "voice"; at: number; frames: number; file: string }
  /** an effect clip's kind or amount: its <Effect>'s props */
  | { op: "fx"; i: number; kind?: string; amount?: number }
  /** how it comes in, goes out or moves throughout: its <Transition>'s in, out or combo set, or taken off with 0 frames (TL7a, TL7e) */
  | { op: "edge"; i: number; side: "in" | "out" | "combo"; kind: string; frames: number }
  /** a <Video>'s or an <Audio>'s own level: its volume prop (TL8a); `i` is the media's own place */
  | { op: "level"; i: number; volume: number }
  /** an <Audio>'s sound played from a copy of its file made on the host (TL8d: its noise reduced, its voice changed):
   *  `file`, a path in the composition's media folder, as its src, and what the copy was made from (`of`) and how, as
   *  its data-voice-of, data-denoise and data-voice. With no `of`, `file` plays as it is and those go */
  | { op: "heard"; i: number; file: string; of?: string; denoise?: boolean; voice?: string }
  /** a <Video>'s footage played from a steadied copy of its file (TL7k): `file` as its src, and what it was made from
   *  (`of`) and at which level, as its data-steady-of and data-steady. With no `of`, `file` plays as it is and those go */
  | { op: "steady"; i: number; file: string; of?: string; level?: string }
  /** a <Video>'s footage played from a copy with its faces retouched (TL7n): `file` as its src, what it was made from
   *  (`of`: its file, or its steadied copy when it is held steady too) and the amounts above 0, as its data-retouch-of
   *  and data-retouch-smooth, -brighten, -slim and -eyes. With no `of`, `file` plays as it is and those go */
  | { op: "retouch"; i: number; file: string; of?: string; smooth?: number; brighten?: number; slim?: number; eyes?: number }
  /** a <Video>'s cutout (TL7l, TL7m): the mattes it wears (raea's Video matte: the folder in the composition's media
   *  folder, the file's rate, one each `every` frames, how many), what they are of (data-matte) and, brushed, the
   *  second brushed at and the strokes' JSON (data-brush-at, data-brush-strokes). With no matte, those go */
  | { op: "cutout"; i: number; kind?: string; matte?: SeqMatte; at?: number; strokes?: string }
  /** a <Video>'s own sound taken out (TL4c): the <Video> muted, and an <Audio> of the same file, from the same place at
   *  the same pace and level, in a new sequence from `at` for `frames` after the composition's last */
  | { op: "extract"; i: number; at: number; frames: number }
  /** a file of the project's put on the timeline from `at` for `frames` (TL3j): a new sequence holding a <Video>, an
   *  <Img> or an <Audio> of it, by `file`, its path in the composition's media folder (media-in.ts brings it there).
   *  In the code after sequence `after` or before sequence `before` (the main track's clips beside it, so what is over
   *  them stays over it), else after the composition's last */
  | { op: "media"; at: number; frames: number; kind: "video" | "image" | "audio"; file: string; after?: number; before?: number }

/** A <Video>'s mattes, as its matte prop holds them. */
export interface SeqMatte {
  dir: string
  fps: number
  every: number
  count: number
}

/** A sequence's keys, a property each: [frame of the sequence, value, ease?] (raea sdk/video nudge.tsx) */
export type SeqKeys = Record<string, [number, number, ("linear" | "hold" | [number, number, number, number])?][]>

export interface SeqClip {
  i: number
  name: string
  label: string
  /** its name prop, written out as a string: what the stage retimes it by while its file is opened again */
  named?: string
  /** the frame its parent starts at: its `from` prop is counted from there */
  base?: number
  /** its length as written, when its parent (or the composition) ends before it does (`to` is cut there) */
  written?: number
  from: number
  to: number
  by: "frame"
  /** the strip's lane: nested sequences below their parent, overlapping ones apart */
  lane: number
  /** a prop the strip can't rewrite (an expression): shown, not edited */
  locked?: string
  /** the keys its <Nudge> holds */
  keys?: SeqKeys
  /** how fast the footage it holds plays, when it holds some at one rate that isn't 1 */
  speed?: number
  /** its footage's speed curve (its media's speedCurve) and the source frames it runs over */
  curve?: [number, number][]
  shows?: number
  /** how its <Nudge> places it without keys: moved, scaled, turned, faded, mirrored, cropped */
  look?: SeqLook
  /** the words it shows, when words are all it shows (a text clip) */
  text?: string
  /** the effect it puts on the picture under it, when an <Effect> is all it holds (an effect clip) */
  effect?: { kind: string; amount: number; parts?: [string, number, number, string?][] }
  /** how it comes in and goes out: its <Transition>'s in and out */
  in?: { kind: string; frames: number }
  out?: { kind: string; frames: number }
  /** how it moves throughout: its <Transition>'s combo, a cycle every `frames` (TL7e) */
  combo?: { kind: string; frames: number }
  /** a <Video> or an <Audio> listed as a clip of its own (asked for with `media`): it plays where the sequence it
   *  is in does, from `startFrom` of its file, at its own level */
  media?: "video" | "audio"
  startFrom?: number
  volume?: number
  /** its sound taken out (muted, or muted={true}): for footage, its sound is an <Audio> of its own (TL4c) */
  muted?: boolean
  /** what it plays, as a path in the composition's media folder, where its src is written as staticFile("…") */
  file?: string
  /** what it plays is a copy of `of` made on the host, its noise reduced or its voice changed (TL8d) */
  heard?: { of: string; denoise?: boolean; voice?: string }
  /** what it plays is a copy of `of` held steady at `level` (TL7k) */
  steady?: { of: string; level: string }
  /** what it plays is a copy of `of` with its faces retouched by these amounts, each 0 to 1 (TL7n) */
  retouch?: { of: string; smooth?: number; brighten?: number; slim?: number; eyes?: number }
  /** it wears a cutout's mattes, made of what it plays (TL7l, TL7m) */
  cutout?: SeqMatte & { kind: string; at?: number; strokes?: string }
}

const MEDIA = /^(Video|OffthreadVideo|Audio)$/
/** The element's flag: written bare or as {true}. */
const flagOf = (el: Jsx, name: string) => {
  const a = attrsOf(el).find((x) => x.name.getText() === name)
  return !!a && (!a.initializer || (ts.isJsxExpression(a.initializer) && a.initializer.expression?.kind === ts.SyntaxKind.TrueKeyword))
}
const mutedOf = (el: Jsx) => flagOf(el, "muted")
/** The element's prop written as a string ("…" or {"…"}). */
function textOf(el: Jsx, name: string): string | undefined {
  const v = attrsOf(el).find((x) => x.name.getText() === name)?.initializer
  const e = v && ts.isJsxExpression(v) ? v.expression : v
  return e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : undefined
}
/** The path in the composition's media folder a media element's src names, where it is written as staticFile("…"). */
function fileOf(el: Jsx): string | undefined {
  const v = attrsOf(el).find((x) => x.name.getText() === "src")?.initializer
  const e = v && ts.isJsxExpression(v) ? v.expression : undefined
  if (!e || !ts.isCallExpression(e) || e.expression.getText() !== "staticFile" || e.arguments.length !== 1) return undefined
  const a = e.arguments[0]
  return ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a) ? a.text : undefined
}
/** A <Video>'s matte prop as the timeline writes it: matte={{ src: staticFile("…"), fps, every?, count }}. */
function matteOf(el: Jsx): SeqMatte | undefined {
  const v = attrsOf(el).find((x) => x.name.getText() === "matte")?.initializer
  const e = v && ts.isJsxExpression(v) ? v.expression : undefined
  if (!e || !ts.isObjectLiteralExpression(e)) return undefined
  const prop = (name: string) => e.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === name)?.initializer
  const num = (name: string) => {
    const x = prop(name)
    return x && ts.isNumericLiteral(x) ? Number(x.text) : undefined
  }
  const src = prop("src")
  const dir = src && ts.isCallExpression(src) && src.expression.getText() === "staticFile" && src.arguments.length === 1 && ts.isStringLiteral(src.arguments[0]) ? src.arguments[0].text : undefined
  const fps = num("fps"), count = num("count"), every = num("every") ?? 1
  return dir && fps && count ? { dir, fps, every, count } : undefined
}
const UNDER_CUTOUT = "it wears a cutout made of what it plays: take the cutout off first, then change it, and cut it out again"
/** What a cutout writes on its <Video>, each taken off before it is written again. */
const CUTOUT_ATTRS = ["matte", "data-matte", "data-brush-at", "data-brush-strokes"]
/** Retouch's amounts, each written as its data-retouch-<amount> prop. */
const AMOUNTS = ["smooth", "brighten", "slim", "eyes"] as const
/** A string prop as JSX writes it: quoted where it can be, else as an expression. */
const textAttr = (name: string, v: string) => (/["\\\n{}]/.test(v) ? `${name}={${JSON.stringify(v)}}` : `${name}="${v}"`)
/** A prop's value that reads the same anywhere in the file: a string, numbers (or arrays of them), or a call of
 *  strings (staticFile("take.mp4")). Anything else names something in scope where it is written. */
const literal = (a: ts.JsxAttribute) => {
  const v = a.initializer
  if (!v || ts.isStringLiteral(v)) return true
  const e = ts.isJsxExpression(v) ? v.expression : undefined
  if (!e) return false
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || /^[-\d\s.,[\]]+$/.test(e.getText())) return true
  return ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.arguments.every((x) => ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x))
}

/** The composition's length and fps as <Composition> writes them. */
export function frameOf(src: string): { fps: number; total: number } {
  const fps = Number(src.match(/fps=\{(\d+(?:\.\d+)?)\}/)?.[1] ?? 30)
  const total = Number(src.match(/<Composition\b[^>]*durationInFrames=\{(\d+)\}/s)?.[1] ?? src.match(/durationInFrames=\{(\d+)\}/)?.[1] ?? 0)
  return { fps, total }
}

/** The source with its <Composition> at least `frames` long; one whose length is worked out in code is left as it is. */
function withTotal(src: string, frames: number): string {
  const m = /<Composition\b[^>]*?durationInFrames=\{(\d+)\}/s.exec(src)
  if (!m || Number(m[1]) >= frames) return src
  const at = m.index + m[0].length - m[1].length - 1
  return src.slice(0, at) + String(frames) + src.slice(at + m[1].length)
}

const isSequence = (n: ts.Node): n is Jsx => (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && tagName(n) === "Sequence"

/** The Sequence an element sits in, if any */
function parentSequence(n: ts.Node): Jsx | undefined {
  for (let p = n.parent; p; p = p.parent) if (isSequence(p)) return p
  return undefined
}

/** Its name prop, where that is written out as a string */
function nameProp(n: Jsx): string | undefined {
  const name = attrsOf(n).find((a) => a.name.getText() === "name")
  return name?.initializer && ts.isStringLiteral(name.initializer) ? name.initializer.text : undefined
}

/** What a clip holds, for its label: its name prop, else the words and the tags in it */
function labelOf(n: Jsx): string {
  const name = nameProp(n)
  if (name !== undefined) return name
  const words: string[] = []
  const tags: string[] = []
  walk(n, (c) => {
    if (c === n) return
    if (ts.isJsxText(c) && c.text.trim()) words.push(c.text.trim())
    const t = tagName(c)
    if (t && /^[A-Z]/.test(t) && t !== "Sequence" && !tags.includes(t)) tags.push(t)
  })
  return [words.join(" ").slice(0, 40), tags.slice(0, 2).join(", ")].filter(Boolean).join(" · ") || "Sequence"
}

/** The components words can sit in and still be only words: layout and motion, nothing drawn of their own. */
const WRAPS = new Set(["AbsoluteFill", "Nudge", "Transition", "Region", "Stagger", "Animate", "Overlay"])
/** The one run of words a sequence shows, when words are all it shows: no footage, no component that draws. */
function wordsIn(el: Jsx): ts.JsxText | undefined {
  const runs: ts.JsxText[] = []
  let other = false
  walk(el, (c) => {
    if (c === el) return
    if (ts.isJsxText(c) && c.text.trim()) runs.push(c)
    const t = tagName(c)
    if (t && /^[A-Z]/.test(t) && !WRAPS.has(t)) other = true
    // words worked out in code aren't the timeline's to rewrite
    if (ts.isJsxExpression(c) && c.expression && !ts.isJsxAttribute(c.parent)) other = true
  })
  return runs.length === 1 && !other ? runs[0] : undefined
}
const FILTERS = /^(blur|brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia)$/
/** An effect's parts as data: one to eight [filter function, number, number, unit?] (sdk/video effects.ts checks the units). */
const partsOk = (v: unknown): v is [string, number, number, string?][] =>
  Array.isArray(v) && v.length > 0 && v.length <= 8 && v.every((p) => Array.isArray(p) && typeof p[0] === "string" && FILTERS.test(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) && (p[3] === undefined || /^(px|deg|)$/.test(p[3])))

/** The <Effect> a sequence holds when that is all it holds, with its kind and amount as written (an amount set in
 *  code reads as NaN; a kind set in code isn't an effect clip). */
function effectIn(el: Jsx): { el: Jsx; kind: string; amount: number; parts?: [string, number, number, string?][] } | undefined {
  let found: Jsx | undefined
  let other = false
  walk(el, (c) => {
    if (c === el) return
    if (ts.isJsxText(c) && c.text.trim()) other = true
    const t = tagName(c)
    if (!t || !(ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c))) return
    if (t === "Effect" && !found) found = c
    else if (!WRAPS.has(t)) other = true
  })
  if (!found || other) return undefined
  const kind = attrsOf(found).find((a) => a.name.getText() === "kind")?.initializer
  if (!kind || !ts.isStringLiteral(kind)) return undefined
  // a plugin's effect is written with its parts: read back when they are plain data
  const written = attrsOf(found).find((a) => a.name.getText() === "parts")?.initializer
  let parts: [string, number, number, string?][] | undefined
  if (written && ts.isJsxExpression(written) && written.expression) {
    try {
      const got = JSON.parse(written.expression.getText()) as unknown
      if (partsOk(got)) parts = got
    } catch {
      // set in code: the effect is listed by its kind alone
    }
  }
  return { el: found, kind: kind.text, amount: numberProp(found, "amount") ?? 1, ...(parts ? { parts } : {}) }
}
/** Words as JSX text: written as they are, or as a string where they hold what JSX would read as code. */
const jsxWords = (text: string) => (/[{}<>&]/.test(text) ? `{${JSON.stringify(text)}}` : text)

/** A sequence's own footage: each <Video> and <Audio> in it that isn't inside a sequence nested in it. */
function mediaIn(el: Jsx): Jsx[] {
  const out: Jsx[] = []
  walk(el, (c) => {
    if (c !== el && (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) && MEDIA.test(tagName(c) ?? "") && parentSequence(c) === el) out.push(c)
  })
  return out
}
/** A media element's speedCurve: its points when written as numbers, null when it is an expression, undefined with none. */
function curveIn(m: Jsx): [number, number][] | null | undefined {
  const a = attrsOf(m).find((x) => x.name.getText() === "speedCurve")
  if (!a) return undefined
  const text = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression?.getText() : undefined
  if (!text || !/^[\d\s.,[\]]+$/.test(text)) return null
  try {
    const v = JSON.parse(text) as unknown
    return Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number")) ? (v as [number, number][]) : null
  } catch {
    return null
  }
}
const startKey = (m: Jsx) => (numberProp(m, "trimBefore") !== undefined ? "trimBefore" : "startFrom")
const endKey = (m: Jsx) => (numberProp(m, "trimAfter") !== undefined ? "trimAfter" : "endAt")
/** The one speed curve a sequence's footage plays by, and the source frames it runs over. */
function curveOf(el: Jsx): { curve: [number, number][]; shows: number } | undefined {
  const media = mediaIn(el)
  const curves = media.map(curveIn)
  const first = curves[0]
  if (!first || curves.some((c) => JSON.stringify(c) !== JSON.stringify(first))) return undefined
  const shows = (numberProp(media[0], endKey(media[0])) ?? NaN) - (numberProp(media[0], startKey(media[0])) ?? 0)
  return shows > 0 ? { curve: first, shows } : undefined
}
/** A speed curve cut `frames` into its clip (a split): the source frames played by then, and the curve each half
 *  plays by, its places measured over that half's own source. The speed changes in a straight line over the source
 *  between two points (sdk/video speed.ts), so the time a stretch takes has a closed form. */
export function curveCut(curve: [number, number][], span: number, frames: number): { source: number; first: [number, number][]; second: [number, number][] } {
  const ps = [...curve].sort((a, b) => a[0] - b[0])
  if (ps[0][0] > 0) ps.unshift([0, ps[0][1]])
  if (ps[ps.length - 1][0] < 1) ps.push([1, ps[ps.length - 1][1]])
  let left = Math.max(0, frames)
  let source = span
  for (let i = 0; i + 1 < ps.length; i++) {
    const len = (ps[i + 1][0] - ps[i][0]) * span
    const a = ps[i][1], b = ps[i + 1][1]
    const all = Math.abs(b - a) < 1e-9 ? len / a : (len * Math.log(b / a)) / (b - a)
    if (left > all) {
      left -= all
      continue
    }
    const k = len > 0 ? (b - a) / len : 0
    source = ps[i][0] * span + Math.min(len, Math.abs(k) < 1e-9 ? left * a : (a * Math.expm1(k * left)) / k)
    break
  }
  const at = Math.min(0.999, Math.max(0.001, source / span))
  const j = Math.max(0, ps.findIndex((q) => q[0] >= at) - 1)
  const [p0, v0] = ps[j], [p1, v1] = ps[Math.min(ps.length - 1, j + 1)]
  const here = p1 > p0 ? v0 + ((v1 - v0) * (at - p0)) / (p1 - p0) : v0
  return {
    source: at * span,
    first: [...ps.filter((q) => q[0] < at).map((q): [number, number] => [q[0] / at, q[1]]), [1, here]],
    second: [[0, here], ...ps.filter((q) => q[0] > at).map((q): [number, number] => [(q[0] - at) / (1 - at), q[1]])],
  }
}
/** A media element's speedCurve rewritten as `curve`. */
function setCurve(m: Jsx, curve: [number, number][], out: Splice[]) {
  const a = attrsOf(m).find((x) => x.name.getText() === "speedCurve")!
  out.push({ at: a.getStart(), end: a.end, text: curveText(curve) })
}
const curveText = (curve: [number, number][]) => `speedCurve={[${curve.map(([at, v]) => `[${Math.round(at * 1000) / 1000}, ${Math.round(v * 1000) / 1000}]`).join(", ")}]}`
/** The one rate a sequence's footage plays at: undefined with no footage or rates that differ, NaN when one is set in code. */
function rateOf(el: Jsx): number | undefined {
  const rates = mediaIn(el).map((m) => numberProp(m, "playbackRate") ?? 1)
  if (!rates.length) return undefined
  if (rates.some((r) => Number.isNaN(r))) return NaN
  return rates.every((r) => r === rates[0]) ? rates[0] : undefined
}

/** The one element that is all `el` holds (whitespace aside), when it is a <`tag`>. */
function only(el: Jsx, tag: string): ts.JsxElement | undefined {
  if (!ts.isJsxElement(el)) return undefined
  const kids = el.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()))
  return kids.length === 1 && ts.isJsxElement(kids[0]) && tagName(kids[0]) === tag ? kids[0] : undefined
}
/** The <Transition> that is all a sequence holds, if it has one: the outer of the editor's two wrappers. */
const transitionIn = (el: Jsx) => only(el, "Transition")
/** The <Nudge> that is all a sequence holds (inside its <Transition>, when it has one), if it has one. */
const nudgeIn = (el: Jsx) => only(transitionIn(el) ?? el, "Nudge")

/** A <Nudge>'s still props as written: a number each, `mirror`, and a crop of four numbers. One set in code is left
 *  out here and named in `coded`, so the timeline doesn't rewrite it. */
function lookOf(nudge: ts.JsxElement): { look: SeqLook; coded: string[] } {
  const look: SeqLook = {}
  const coded: string[] = []
  for (const k of STILL) {
    const v = numberProp(nudge, k)
    if (v === undefined) continue
    if (Number.isNaN(v)) coded.push(k)
    else look[k] = v
  }
  const mirror = attrsOf(nudge).find((a) => a.name.getText() === "mirror")
  if (mirror) {
    const e = mirror.initializer && ts.isJsxExpression(mirror.initializer) ? mirror.initializer.expression : undefined
    if (!mirror.initializer || e?.kind === ts.SyntaxKind.TrueKeyword) look.mirror = true
    else if (e?.kind !== ts.SyntaxKind.FalseKeyword) coded.push("mirror")
  }
  const crop = attrsOf(nudge).find((a) => a.name.getText() === "crop")
  if (crop) {
    const text = crop.initializer && ts.isJsxExpression(crop.initializer) ? crop.initializer.expression?.getText() : undefined
    let got: unknown
    try {
      got = text && /^[\d\s.,[\]]+$/.test(text) ? JSON.parse(text) : undefined
    } catch {
      got = undefined
    }
    if (Array.isArray(got) && got.length === 4 && got.every((n) => typeof n === "number")) look.crop = got as [number, number, number, number]
    else coded.push("crop")
  }
  // a blend as a string, a mask and a key as objects of plain values; anything else is the code's
  const blend = attrsOf(nudge).find((a) => a.name.getText() === "blend")
  if (blend) {
    const init = blend.initializer, e = init && ts.isJsxExpression(init) ? init.expression : init
    const kind = e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text : undefined
    if (kind && (BLEND_KINDS as string[]).includes(kind)) {
      if (kind !== "normal") look.blend = kind as Blend
    } else coded.push("blend")
  }
  for (const [k, keys, wrong] of [["mask", MASK_KEYS, (v: Mask) => maskError(v)], ["chroma", KEY_KEYS, (v: ChromaKey) => chromaError(v)], ["adjust", ADJUST_KINDS, (v: Adjust) => adjustError(v)]] as const) {
    const a = attrsOf(nudge).find((x) => x.name.getText() === k)
    if (!a) continue
    const o = plainObject(a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined)
    if (o && Object.keys(o).every((p) => (keys as readonly string[]).includes(p)) && !wrong(o as never)) (look as Record<string, unknown>)[k] = o
    else coded.push(k)
  }
  return { look, coded }
}

/** An object literal of plain values (numbers, strings, true and false) as written, or undefined when any is code. */
function plainObject(e: ts.Expression | undefined): Record<string, number | string | boolean> | undefined {
  if (!e || !ts.isObjectLiteralExpression(e)) return undefined
  const out: Record<string, number | string | boolean> = {}
  for (const p of e.properties) {
    if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return undefined
    const v = p.initializer
    if (ts.isNumericLiteral(v)) out[p.name.text] = Number(v.text)
    else if (ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(v.operand)) out[p.name.text] = -Number(v.operand.text)
    else if (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) out[p.name.text] = v.text
    else if (v.kind === ts.SyntaxKind.TrueKeyword || v.kind === ts.SyntaxKind.FalseKeyword) out[p.name.text] = v.kind === ts.SyntaxKind.TrueKeyword
    else return undefined
  }
  return out
}

/** A mask or a key written as an object of its values, in their order, numbers to three places. */
const objectText = (o: object, keys: readonly string[]) =>
  `{{ ${keys.flatMap((k) => {
    const v = (o as Record<string, unknown>)[k]
    return v === undefined || v === false ? [] : [`${k}: ${typeof v === "number" ? Math.round(v * 1000) / 1000 : JSON.stringify(v)}`]
  }).join(", ")} }}`

/** A <Transition>'s `in`, `out` or `combo` as written: undefined with none, null when it isn't a plain { kind, frames }. */
function edgeOf(x: ts.JsxElement, side: "in" | "out" | "combo"): { kind: string; frames: number } | undefined | null {
  const a = attrsOf(x).find((p) => p.name.getText() === side)
  if (!a) return undefined
  const init = a.initializer
  if (!init || !ts.isJsxExpression(init) || !init.expression) return null
  try {
    const got = JSON.parse(init.expression.getText().replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')) as { kind?: unknown; frames?: unknown }
    return typeof got.kind === "string" && typeof got.frames === "number" ? { kind: got.kind, frames: got.frames } : null
  } catch {
    return null
  }
}

/** The keys a <Nudge> is written with: undefined with none, null when they aren't plain numbers the strip can
 *  rewrite (a variable, a computed value). */
function keysOf(nudge: ts.JsxElement): SeqKeys | undefined | null {
  const a = attrsOf(nudge).find((x) => x.name.getText() === "keys")
  if (!a) return undefined
  const init = a.initializer
  if (!init || !ts.isJsxExpression(init) || !init.expression) return null
  try {
    const got = JSON.parse(init.expression.getText().replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')) as SeqKeys
    const ok = Object.values(got).every((ks) => Array.isArray(ks) && ks.every((k) => Array.isArray(k) && typeof k[0] === "number" && typeof k[1] === "number"))
    return ok ? got : null
  } catch {
    return null
  }
}

/** Keys as the file holds them: one readable prop, a property each. */
const keysText = (keys: SeqKeys) =>
  `keys={{ ${Object.entries(keys)
    .filter(([, ks]) => ks.length)
    // (a mask's, a key's or a crop's number by its dotted name, quoted: "mask.x")
    .map(([p, ks]) => `${/^[A-Za-z_]\w*$/.test(p) ? p : JSON.stringify(p)}: [${ks.map((k) => `[${k.map((v) => (Array.isArray(v) ? `[${v.join(", ")}]` : JSON.stringify(v))).join(", ")}]`).join(", ")}]`)
    .join(", ")} }}`

interface Span {
  el: Jsx
  /** its start and end in the composition's frames */
  from: number
  to: number
  /** where its parent's time starts */
  base: number
  /** its length as written, when its parent (or the composition) ends before it does: `to` is cut there */
  written?: number
  depth: number
  locked?: string
}

function spans(file: ts.SourceFile, total: number): Map<number, Span> {
  const list = elements(file)
  const out = new Map<number, Span>()
  const byEl = new Map<Jsx, Span>()
  list.forEach((el, i) => {
    if (!isSequence(el)) return
    const up = parentSequence(el)
    const parent = up ? byEl.get(up) : undefined
    const base = parent?.from ?? 0
    const end = parent?.to ?? total
    const from = numberProp(el, "from")
    const dur = numberProp(el, "durationInFrames")
    const locked = Number.isNaN(from) ? "from" : Number.isNaN(dur) ? "durationInFrames" : parent?.locked
    const start = base + (Number.isFinite(from) ? from! : 0)
    const to = Math.min(end, Number.isFinite(dur) ? start + dur! : end)
    const span: Span = { el, from: start, to, base, ...(Number.isFinite(dur) && start + dur! > to ? { written: dur! } : {}), depth: parent ? parent.depth + 1 : 0, ...(locked ? { locked } : {}) }
    out.set(i, span)
    byEl.set(el, span)
  })
  return out
}

/** What the frames from `a` to `b` are drawn from (raea docs/timeline.feature TL10c): the code outside the
 *  composition's outermost sequences, and each of those that is on in the range, with where it sits. Two sources
 *  whose answers are the same draw the same frames there, so an edit to one sequence leaves standing the frames of
 *  every range it isn't on. A sequence whose span is set in code can be on anywhere: then it is the whole source. */
export function rangeSource(src: string, [a, b]: [number, number]): string {
  const file = parse(src)
  const { total } = frameOf(src)
  const outer = [...spans(file, total).values()].filter((s) => s.depth === 0)
  if (outer.some((s) => s.locked)) return `${a}:${b}\0${src}`
  let rest = ""
  let at = 0
  const on: string[] = []
  for (const s of outer.sort((x, y) => x.el.getStart() - y.el.getStart())) {
    rest += src.slice(at, s.el.getStart())
    at = s.el.end
    if (s.from < b && s.to > a) on.push(`${s.from}:${s.to}\0${s.el.getText()}`)
  }
  return [`${a}:${b}`, rest + src.slice(at), ...on].join("\0")
}

/** What a <Video> or an <Audio> plays, for its clip's name: its file's name where its src is written out. */
function mediaLabel(el: Jsx): string {
  const src = attrsOf(el).find((a) => a.name.getText() === "src")?.initializer?.getText() ?? ""
  return src.match(/["'`]([^"'`]+)["'`]/)?.[1].split("/").pop() ?? tagName(el) ?? "media"
}

/** The composition's sequences as clips on the strip, in the composition's frames; with `media`, each <Video> and
 *  <Audio> after them as a clip of its own (the timeline SDK's tracks: raea docs/timeline.feature TL0c). */
export function sequencesOf(src: string, o: { media?: boolean } = {}): { clips: SeqClip[]; fps: number; total: number } {
  const { fps, total } = frameOf(src)
  const file = parse(src)
  const found = spans(file, total)
  const all = [...found.entries()]
  // a lane per depth, and more where clips at one depth overlap
  const lanes: { depth: number; ends: number }[] = []
  const clips = all
    .sort((a, b) => a[1].depth - b[1].depth || a[1].from - b[1].from)
    .map(([i, s]) => {
      let lane = lanes.findIndex((l) => l.depth === s.depth && l.ends <= s.from)
      if (lane < 0) {
        lanes.push({ depth: s.depth, ends: s.to })
        lane = lanes.length - 1
      } else lanes[lane].ends = s.to
      const nudge = nudgeIn(s.el)
      const keys = nudge ? keysOf(nudge) : undefined
      const look = nudge ? lookOf(nudge).look : undefined
      const curve = curveOf(s.el)
      const rate = curve ? undefined : rateOf(s.el)
      const words = wordsIn(s.el)?.text.trim().replace(/\s+/g, " ")
      const fx = effectIn(s.el)
      const x = transitionIn(s.el)
      const enter = x ? edgeOf(x, "in") : undefined, exit = x ? edgeOf(x, "out") : undefined, combo = x ? edgeOf(x, "combo") : undefined
      const named = nameProp(s.el)
      return { i, name: "Sequence", label: labelOf(s.el), ...(named !== undefined ? { named } : {}), base: s.base, ...(s.written !== undefined ? { written: s.written } : {}), from: s.from, to: s.to, by: "frame" as const, lane, ...(s.locked ? { locked: s.locked } : {}), ...(keys ? { keys } : {}), ...(rate && rate !== 1 ? { speed: rate } : {}), ...curve, ...(look && Object.keys(look).length ? { look } : {}), ...(words ? { text: words } : {}), ...(fx ? { effect: { kind: fx.kind, amount: Number.isNaN(fx.amount) ? 1 : fx.amount, ...(fx.parts ? { parts: fx.parts } : {}) } } : {}), ...(enter ? { in: enter } : {}), ...(exit ? { out: exit } : {}), ...(combo ? { combo } : {}) }
    })
  // lanes in order of depth, so a parent is above what's in it
  const order = lanes.map((l, k) => ({ l, k })).sort((a, b) => a.l.depth - b.l.depth || a.k - b.k)
  const at = new Map(order.map((o, n) => [o.k, n]))
  const seqs = clips.map((c) => ({ ...c, lane: at.get(c.lane)! })).sort((a, b) => a.i - b.i)
  if (!o.media) return { clips: seqs, fps, total }
  const media: SeqClip[] = []
  elements(file).forEach((el, i) => {
    if (!MEDIA.test(tagName(el) ?? "")) return
    const up = parentSequence(el)
    const span = up ? [...found.values()].find((s) => s.el === up) : undefined
    const start = numberProp(el, "startFrom") ?? numberProp(el, "trimBefore") ?? 0
    const rate = numberProp(el, "playbackRate") ?? 1
    const volume = numberProp(el, "volume")
    const coded = [start, rate, volume].some((v) => Number.isNaN(v))
    const plays = fileOf(el), of = textOf(el, "data-voice-of"), voice = textOf(el, "data-voice")
    const heard = plays && of ? { of, ...(flagOf(el, "data-denoise") && { denoise: true }), ...(voice && { voice }) } : undefined
    const still = textOf(el, "data-steady-of"), level = textOf(el, "data-steady")
    const steady = plays && still ? { of: still, level: level ?? "" } : undefined
    const touched = textOf(el, "data-retouch-of")
    const worn = matteOf(el), cutKind = textOf(el, "data-matte"), brushAt = numberProp(el, "data-brush-at"), strokes = textOf(el, "data-brush-strokes")
    const cutout = worn ? { ...worn, kind: cutKind ?? "", ...(brushAt !== undefined && Number.isFinite(brushAt) && { at: brushAt }), ...(strokes && { strokes }) } : undefined
    const retouch = plays && touched ? { of: touched, ...Object.fromEntries(AMOUNTS.flatMap((k) => { const n = numberProp(el, `data-retouch-${k}`); return n !== undefined && n > 0 ? [[k, n]] : [] })) } : undefined
    media.push({ i, name: tagName(el)!, label: mediaLabel(el), from: span?.from ?? 0, to: span?.to ?? total, by: "frame", lane: 0, media: tagName(el) === "Audio" ? "audio" : "video", startFrom: Number.isNaN(start) ? 0 : start, ...(rate !== 1 && !Number.isNaN(rate) ? { speed: rate } : {}), ...(volume !== undefined && !Number.isNaN(volume) ? { volume } : {}), ...(mutedOf(el) ? { muted: true } : {}), ...(coded ? { locked: "set in code" } : {}), ...(plays && { file: plays }), ...(heard && { heard }), ...(steady && { steady }), ...(retouch && { retouch }), ...(cutout && { cutout }) })
  })
  return { clips: [...seqs, ...media], fps, total }
}

interface Splice {
  at: number
  end: number
  text: string
}
const apply = (src: string, s: Splice[]) => [...s].sort((a, b) => b.at - a.at).reduce((t, x) => t.slice(0, x.at) + x.text + t.slice(x.end), src)

/** A prop written as `name={value}`: replaced where it is, or put right after the tag */
function setProp(el: Jsx, name: string, value: number, out: Splice[]) {
  const a = attrsOf(el).find((x) => x.name.getText() === name)
  const text = `${name}={${Math.round(value * 1000) / 1000}}`
  if (a) out.push({ at: a.getStart(), end: a.end, text })
  else out.push({ at: tagNode(el).end, end: tagNode(el).end, text: ` ${text}` })
}

/** A media element set to play `file` (a path in the composition's media folder), its src followed by `said` (what a
 *  copy was made from and how), the old `drop` props each taken out with the space before it. */
function playing(el: Jsx, file: string, said: string[], drop: string[]): Splice[] {
  const at = attrsOf(el).find((x) => x.name.getText() === "src")
  if (!at || fileOf(el) === undefined) throw new Error("its src isn't a file of the composition's media folder (staticFile), so the timeline can't change what it plays")
  if (!file.trim() || /^[a-z][a-z0-9+.-]*:/i.test(file) || file.split("/").includes("..")) throw new Error(`${JSON.stringify(file)} isn't a path in the composition's media folder`)
  const out: Splice[] = [{ at: at.getStart(), end: at.end, text: [`src={staticFile(${JSON.stringify(file)})}`, ...said].join(" ") }]
  for (const a of attrsOf(el)) if (drop.includes(a.name.getText())) out.push({ at: a.getFullStart(), end: a.end, text: "" })
  return out
}

/** The element's text with its media moved on by `frames` (each <Video>/<Audio> not inside a nested Sequence starts
 *  that much later in its file), and its from and durationInFrames set, for the second half of a split. */
function secondHalf(src: string, el: Jsx, from: number, dur: number, frames: number): string {
  const start = el.getStart()
  const splices: Splice[] = []
  setProp(el, "from", from, splices)
  setProp(el, "durationInFrames", dur, splices)
  walk(el, (c) => {
    if (c === el || !(ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) || !MEDIA.test(tagName(c) ?? "") || parentSequence(c) !== el) return
    const key = numberProp(c, "trimBefore") !== undefined ? "trimBefore" : "startFrom"
    const was = numberProp(c, key) ?? 0
    if (Number.isNaN(was)) throw new Error(`<${tagName(c)}>'s ${key} is an expression, so the split can't move its media on; split it in the code`)
    // under a speed curve: it starts where the curve had got to, and plays by the rest of the curve
    const curve = curveIn(c)
    if (curve) {
      const cut = curveCut(curve, (numberProp(c, endKey(c)) ?? NaN) - was, frames)
      setProp(c, key, was + cut.source, splices)
      return setCurve(c, cut.second, splices)
    }
    const rate = numberProp(c, "playbackRate") ?? 1
    setProp(c, key, was + frames * (Number.isFinite(rate) ? rate : 1), splices)
  })
  return apply(src.slice(start, el.end), splices.map((s) => ({ ...s, at: s.at - start, end: s.end - start })))
}

/** One operation on the source as it stands. */
function applyOne(src: string, o: SeqOp): string {
  const file = parse(src)
  const { total } = frameOf(src)
  if (o.op === "level") {
    const el = elements(file)[o.i]
    if (!el || !MEDIA.test(tagName(el) ?? "")) throw new Error(`no footage or sound ${o.i} in the composition`)
    if (Number.isNaN(numberProp(el, "volume"))) throw new Error("its volume is set in code, so the timeline can't rewrite it")
    const out: Splice[] = []
    setProp(el, "volume", Math.max(0, o.volume), out)
    return apply(src, out)
  }
  if (o.op === "heard") {
    const el = elements(file)[o.i]
    // (a copy is a sound: footage's sound is taken out onto a sound track first, TL4c)
    if (!el || tagName(el) !== "Audio") throw new Error(`no sound ${o.i} in the composition: take a <Video>'s sound out onto a sound track first`)
    const said = o.of ? [textAttr("data-voice-of", o.of), ...(o.denoise ? ["data-denoise"] : []), ...(o.voice ? [textAttr("data-voice", o.voice)] : [])] : []
    return apply(src, playing(el, o.file, said, ["data-voice-of", "data-denoise", "data-voice"]))
  }
  if (o.op === "steady") {
    const el = elements(file)[o.i]
    if (!el || !/^(Video|OffthreadVideo)$/.test(tagName(el) ?? "")) throw new Error(`no footage ${o.i} in the composition`)
    // (a retouch is made from the steadied copy: changing what is under it would leave it showing the old)
    if (textOf(el, "data-retouch-of") !== undefined) throw new Error("its retouch was made from its steadied picture: take Retouch off first, then change Stabilise, and retouch it again")
    if (attrsOf(el).some((a) => a.name.getText() === "matte")) throw new Error(UNDER_CUTOUT)
    const said = o.of ? [textAttr("data-steady-of", o.of), ...(o.level ? [textAttr("data-steady", o.level)] : [])] : []
    return apply(src, playing(el, o.file, said, ["data-steady-of", "data-steady"]))
  }
  if (o.op === "retouch") {
    const el = elements(file)[o.i]
    if (!el || !/^(Video|OffthreadVideo)$/.test(tagName(el) ?? "")) throw new Error(`no footage ${o.i} in the composition`)
    const amount = (k: (typeof AMOUNTS)[number]) => {
      const n = o[k]
      if (n !== undefined && !(typeof n === "number" && n >= 0 && n <= 1)) throw new Error(`Retouch's ${k} is from 0 to 1: ${JSON.stringify(n)} isn't`)
      return n ? [`data-retouch-${k}={${Math.round(n * 100) / 100}}`] : []
    }
    if (attrsOf(el).some((a) => a.name.getText() === "matte")) throw new Error(UNDER_CUTOUT)
    const said = o.of ? [textAttr("data-retouch-of", o.of), ...AMOUNTS.flatMap(amount)] : []
    return apply(src, playing(el, o.file, said, ["data-retouch-of", ...AMOUNTS.map((k) => `data-retouch-${k}`)]))
  }
  if (o.op === "cutout") {
    const el = elements(file)[o.i]
    if (!el || !/^(Video|OffthreadVideo)$/.test(tagName(el) ?? "")) throw new Error(`no footage ${o.i} in the composition`)
    const out: Splice[] = attrsOf(el).filter((a) => CUTOUT_ATTRS.includes(a.name.getText())).map((a) => ({ at: a.getFullStart(), end: a.end, text: "" }))
    if (o.matte) {
      const m = o.matte
      if (!m.dir.trim() || /^[a-z][a-z0-9+.-]*:/i.test(m.dir) || m.dir.split("/").includes("..")) throw new Error(`${JSON.stringify(m.dir)} isn't a folder in the composition's media folder`)
      if (!(m.fps > 0) || !(m.count >= 1) || !(m.every >= 1)) throw new Error("a cutout's mattes need the file's rate, how many there are, and every 1 or more")
      const at = attrsOf(el).find((x) => x.name.getText() === "src")
      if (!at) throw new Error("its src isn't written as a prop, so the timeline can't put a cutout on it")
      const said = [
        `matte={{ src: staticFile(${JSON.stringify(m.dir)}), fps: ${Math.round(m.fps * 1e6) / 1e6}, ${m.every > 1 ? `every: ${m.every}, ` : ""}count: ${m.count} }}`,
        ...(o.kind ? [textAttr("data-matte", o.kind)] : []),
        ...(o.at !== undefined ? [`data-brush-at={${Math.round(o.at * 10000) / 10000}}`] : []),
        ...(o.strokes ? [textAttr("data-brush-strokes", o.strokes)] : []),
      ]
      out.push({ at: at.end, end: at.end, text: ` ${said.join(" ")}` })
    }
    return importing(apply(src, out), "staticFile")
  }
  if (o.op === "extract") {
    const el = elements(file)[o.i]
    if (!el || !/^(Video|OffthreadVideo)$/.test(tagName(el) ?? "")) throw new Error(`no footage ${o.i} in the composition`)
    if (mutedOf(el)) throw new Error("its sound is on a sound track already")
    // the same stretch of the file played the same way, each prop copied as written
    const NAMES = ["src", "startFrom", "trimBefore", "endAt", "trimAfter", "playbackRate", "speedCurve", "volume", "loop"]
    const kept = attrsOf(el).filter((a) => NAMES.includes(a.name.getText()))
    if (!kept.some((a) => a.name.getText() === "src")) throw new Error("that footage has no src to take its sound from")
    const coded = kept.filter((a) => !literal(a)).map((a) => a.name.getText())
    if (coded.length) throw new Error(`its ${coded.join(" and ")} ${coded.length > 1 ? "are" : "is"} worked out in code, so its sound can't be written beside it: take it out in the code`)
    const outer = [...spans(file, total).values()].filter((x) => x.depth === 0).sort((a, b) => a.el.end - b.el.end)
    const last = outer[outer.length - 1]
    if (!last) throw new Error("this composition has no sequences to put the sound beside: its picture is all its own code's")
    const line = src.lastIndexOf("\n", last.el.getStart())
    const pad = src.slice(line + 1, last.el.getStart()).match(/^\s*/)?.[0] ?? ""
    const name = mediaLabel(el).replace(/["{}<>\\\n]/g, "")
    const text = [`<Sequence from={${Math.max(0, Math.round(o.at))}} durationInFrames={${Math.max(1, Math.round(o.frames))}} name="Sound: ${name}">`, `  <Audio ${kept.map((a) => a.getText()).join(" ")} />`, "</Sequence>"]
    // the footage silent: a muted={false} set true, else muted put after the tag
    const m = attrsOf(el).find((x) => x.name.getText() === "muted")
    const quiet: Splice = m ? { at: m.getStart(), end: m.end, text: "muted" } : { at: tagNode(el).end, end: tagNode(el).end, text: " muted" }
    return importing(importing(apply(src, [quiet, { at: last.el.end, end: last.el.end, text: `\n${text.map((l) => pad + l).join("\n")}` }]), "Sequence"), "Audio")
  }
  if (o.op === "effect") {
    if (!/^[a-z][a-z-]*$/.test(o.kind)) throw new Error("which effect?")
    // after the composition's last sequence that sits in no other: an effect is on what is drawn before it
    const outer = [...spans(file, total).values()].filter((x) => x.depth === 0).sort((a, b) => a.el.end - b.el.end)
    const last = outer[outer.length - 1]
    if (!last) throw new Error("this composition has no sequences to put an effect over: its picture is all its own code's")
    const line = src.lastIndexOf("\n", last.el.getStart())
    const pad = src.slice(line + 1, last.el.getStart()).match(/^\s*/)?.[0] ?? ""
    const amount = Math.round(Math.min(1, Math.max(0, o.amount)) * 1000) / 1000
    if (o.parts !== undefined && !partsOk(o.parts)) throw new Error("an effect's parts are [filter function, value at 0, value at 1, unit] entries")
    const text = [`<Sequence from={${Math.max(0, Math.round(o.at))}} durationInFrames={${Math.max(1, Math.round(o.frames))}} name="Effect: ${o.kind}">`, `  <Effect kind="${o.kind}"${o.parts ? ` parts={${JSON.stringify(o.parts)}}` : ""}${amount === 1 ? "" : ` amount={${amount}}`} />`, "</Sequence>"]
    return importing(importing(apply(src, [{ at: last.el.end, end: last.el.end, text: `\n${text.map((l) => pad + l).join("\n")}` }]), "Sequence"), "Effect")
  }
  if (o.op === "media") {
    const tag = { video: "Video", image: "Img", audio: "Audio" }[o.kind]
    if (!tag) throw new Error("a file goes on the timeline as footage, a still or a sound")
    if (!o.file || path.isAbsolute(o.file) || o.file.split("/").some((p) => p === ".." || p === "") || !MEDIA_FILE[o.kind].test(o.file)) throw new Error(`a ${o.kind === "image" ? "still" : o.kind === "audio" ? "sound" : "piece of footage"} is named by its path in the composition's media folder`)
    // beside the main track's clip before it (or the one after it), so what is drawn over them is drawn over it
    const all = [...spans(file, total).entries()]
    const outer = all.filter(([, x]) => x.depth === 0).map(([, x]) => x).sort((a, b) => a.el.end - b.el.end)
    const near = o.after ?? o.before
    const by = near === undefined ? undefined : all.find(([i, x]) => i === near && x.depth === 0)?.[1]
    const last = outer[outer.length - 1]
    if (!last) throw new Error("this composition has no sequences to put the file beside: its picture is all its own code's")
    const at = by ? (o.after !== undefined ? by.el.end : by.el.getStart()) : last.el.end
    const anchor = (by ?? last).el
    const line = src.lastIndexOf("\n", anchor.getStart())
    const pad = src.slice(line + 1, anchor.getStart()).match(/^\s*/)?.[0] ?? ""
    const name = o.file.split("/").pop()!.replace(/["{}<>\\\n]/g, "")
    // footage and stills fit the frame as CapCut's canvas does, the whole picture shown
    const fit = o.kind === "audio" ? "" : ` style={{ width: "100%", height: "100%", objectFit: "contain" }}`
    const text = [`<Sequence from={${Math.max(0, Math.round(o.at))}} durationInFrames={${Math.max(1, Math.round(o.frames))}} name="${name}">`, `  <${tag} src={staticFile(${JSON.stringify(o.file)})}${fit} />`, "</Sequence>"]
    const block = text.map((l) => pad + l).join("\n")
    const splice: Splice = by && o.after === undefined ? { at, end: at, text: `${text[0]}\n${text.slice(1).map((l) => pad + l).join("\n")}\n${pad}` } : { at, end: at, text: `\n${block}` }
    // the film grows: by the file's length where it went in on the main track (the clips after it moved on), and to
    // its end where it runs past the last frame, as CapCut's project is as long as what is on it
    const grown = Math.max(total + (by ? Math.max(1, Math.round(o.frames)) : 0), Math.max(0, Math.round(o.at)) + Math.max(1, Math.round(o.frames)))
    return importing(importing(importing(withTotal(apply(src, [splice]), grown), "Sequence"), tag), "staticFile")
  }
  if (o.op === "voice") {
    // (a file on this computer is copied into the media folder before it gets here: media-in.ts opsInMedia)
    if (!o.file || path.isAbsolute(o.file) || o.file.split("/").some((p) => p === ".." || p === "") || !MEDIA_FILE.audio.test(o.file)) throw new Error("a recording is named by its path in the composition's media folder")
    const outer = [...spans(file, total).values()].filter((x) => x.depth === 0).sort((a, b) => a.el.end - b.el.end)
    const last = outer[outer.length - 1]
    if (!last) throw new Error("this composition has no sequences to put a recording beside: its sound is all its own code's")
    const line = src.lastIndexOf("\n", last.el.getStart())
    const pad = src.slice(line + 1, last.el.getStart()).match(/^\s*/)?.[0] ?? ""
    const text = [`<Sequence from={${Math.max(0, Math.round(o.at))}} durationInFrames={${Math.max(1, Math.round(o.frames))}} name="Voice">`, `  <Audio src={staticFile(${JSON.stringify(o.file)})} />`, "</Sequence>"]
    return importing(importing(importing(apply(src, [{ at: last.el.end, end: last.el.end, text: `\n${text.map((l) => pad + l).join("\n")}` }]), "Sequence"), "Audio"), "staticFile")
  }
  if (o.op === "fx") {
    const at = spans(file, total).get(o.i)
    const fx = at && effectIn(at.el)
    if (!fx) throw new Error("that sequence isn't an effect clip: an <Effect> with a written kind, and nothing else")
    const out: Splice[] = []
    if (o.kind !== undefined) {
      if (!/^[a-z][a-z-]*$/.test(o.kind)) throw new Error("which effect?")
      const a = attrsOf(fx.el).find((x) => x.name.getText() === "kind")!
      out.push({ at: a.getStart(), end: a.end, text: `kind="${o.kind}"` })
      // its name says what it is, where the timeline wrote one
      const name = attrsOf(at.el).find((x) => x.name.getText() === "name")
      if (name?.initializer && ts.isStringLiteral(name.initializer) && name.initializer.text === `Effect: ${fx.kind}`) out.push({ at: name.getStart(), end: name.end, text: `name="Effect: ${o.kind}"` })
    }
    if (o.amount !== undefined) {
      if (Number.isNaN(fx.amount)) throw new Error("its amount is set in code, so the timeline can't rewrite it")
      setProp(fx.el, "amount", Math.min(1, Math.max(0, o.amount)), out)
    }
    return apply(src, out)
  }
  if (o.op === "text") {
    const words = o.text.trim()
    if (!words) throw new Error("text says something")
    // after the composition's last sequence that sits in no other, on a line of its own at the same indent
    const outer = [...spans(file, total).values()].filter((x) => x.depth === 0).sort((a, b) => a.el.end - b.el.end)
    const last = outer[outer.length - 1]
    if (!last) throw new Error("this composition has no sequences to put text beside: its picture is all its own code's")
    const line = src.lastIndexOf("\n", last.el.getStart())
    const pad = src.slice(line + 1, last.el.getStart()).match(/^\s*/)?.[0] ?? ""
    const from = Math.max(0, Math.round(o.at))
    // its style: the one given (checked: type and colour, plain values), else raea's title
    const given = o.style
    if (given && (!["top", "center", "bottom"].includes(given.place) || !given.style || Object.entries(given.style).some(([k, v]) => !/^[a-zA-Z]+$/.test(k) || !(typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && v.length <= 120 && !/[{}<>;`\\]|url\(|expression/i.test(v))))) throw new Error("a text's style is where it stands (top, center or bottom) and plain CSS values")
    const css = given?.style ?? { color: "white", fontSize: 72, fontWeight: 700, textShadow: "0 2px 16px rgba(0, 0, 0, 0.6)" }
    const place = given?.place ?? "bottom"
    const fill = place === "top" ? `justifyContent: "flex-start", paddingTop: "8%"` : place === "center" ? `justifyContent: "center"` : `justifyContent: "flex-end", paddingBottom: "12%"`
    const text = [
      `<Sequence from={${from}} durationInFrames={${Math.max(1, Math.round(o.frames))}} name="Text">`,
      `  <AbsoluteFill style={{ alignItems: "center", ${fill} }}>`,
      `    <h1 style={{ margin: 0, textAlign: "center", ${Object.entries(css).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")} }}>${jsxWords(words)}</h1>`,
      "  </AbsoluteFill>",
      "</Sequence>",
    ]
    return importing(importing(apply(src, [{ at: last.el.end, end: last.el.end, text: `\n${text.map((l) => pad + l).join("\n")}` }]), "Sequence"), "AbsoluteFill")
  }
  const s = spans(file, total).get(o.i)
  if (!s) throw new Error(`no sequence ${o.i} in the composition`)
  if (o.op === "words") {
    const run = wordsIn(s.el)
    if (!run) throw new Error("this sequence shows more than words, or its words are worked out in code: change them in the code")
    if (!o.text.trim()) throw new Error("text says something: delete the clip to take its words off")
    // the words changed where they are, the space around them kept
    const lead = run.text.match(/^\s*/)?.[0] ?? "", trail = run.text.match(/\s*$/)?.[0] ?? ""
    return apply(src, [{ at: run.getFullStart(), end: run.end, text: `${lead}${jsxWords(o.text.trim())}${trail}` }])
  }
  if (s.locked) throw new Error(`this <Sequence>'s ${s.locked} is set in code, so the timeline can't rewrite it`)
  const el = s.el
  const splices: Splice[] = []
  if (o.op === "move") {
    const from = Math.round(o.from)
    const to = Math.max(from + 1, Math.round(o.to))
    setProp(el, "from", from - s.base, splices)
    // carried, its length as shown kept: its length as written stays (one cut where its parent ends is shown cut, and
    // writing that back shortened it: 11-14, the crate carried past the scene's end and back came back 6 frames short)
    setProp(el, "durationInFrames", s.written !== undefined && to - from === s.to - s.from ? s.written : to - from, splices)
    return apply(src, splices)
  }
  if (o.op === "edge") {
    const text = `${o.side}={{ kind: ${JSON.stringify(o.kind)}, frames: ${Math.max(0, Math.round(o.frames))} }}`
    const on = o.frames > 0
    const x = transitionIn(el)
    if (x) {
      if (edgeOf(x, o.side) === null) throw new Error(`this part's transition ${o.side} is set in code, so the timeline can't rewrite it`)
      const a = attrsOf(x).find((p) => p.name.getText() === o.side)
      const tag = x.openingElement.tagName
      if (a) splices.push({ at: on ? a.getStart() : a.getFullStart(), end: a.end, text: on ? text : "" })
      else if (on) splices.push({ at: tag.end, end: tag.end, text: ` ${text}` })
      return apply(src, splices)
    }
    if (!on) return src
    if (!ts.isJsxElement(el)) throw new Error("a sequence with nothing in it has nothing to bring in")
    // everything the sequence holds (its <Nudge> too), inside one <Transition>
    const open = el.openingElement.end, close = el.closingElement.getStart()
    return importing(apply(src, [{ at: open, end: open, text: `<Transition ${text}>` }, { at: close, end: close, text: "</Transition>" }]), "Transition")
  }
  if (o.op === "curve") {
    const media = mediaIn(el)
    if (!media.length) throw new Error("this sequence holds no footage to speed up: its pace is its own code's")
    if (!(o.frames >= 1) || !(o.source >= 1)) throw new Error("a speed curve runs over at least a frame of footage")
    for (const m of media) {
      const had = attrsOf(m).find((x) => x.name.getText() === "speedCurve")
      if (had && curveIn(m) === null) throw new Error("its footage's speedCurve is set in code, so the timeline can't rewrite it")
      const start = numberProp(m, startKey(m)) ?? 0
      if (Number.isNaN(start) || Number.isNaN(numberProp(m, "playbackRate") ?? 1)) throw new Error("where its footage starts or how fast it plays is set in code, so the timeline can't put a speed curve on it")
      if (!o.curve) {
        // the curve off: the same footage, from its start to where the curve ended, at 1x
        if (had) splices.push({ at: had.getFullStart(), end: had.end, text: "" })
        continue
      }
      // the curve wins over a rate, so the rate goes (the curve written where it was); it runs from the footage's
      // start over the source it shows
      const rate = attrsOf(m).find((x) => x.name.getText() === "playbackRate")
      const end = attrsOf(m).find((x) => x.name.getText() === endKey(m))
      const ends = `${endKey(m)}={${Math.round((start + o.source) * 1000) / 1000}}`
      if (had) splices.push({ at: had.getStart(), end: had.end, text: curveText(o.curve) })
      if (rate) splices.push({ at: rate.getStart(), end: rate.end + (had && src[rate.end] === " " ? 1 : 0), text: had ? "" : curveText(o.curve) })
      if (end) splices.push({ at: end.getStart(), end: end.end, text: ends })
      // what it lacks, after the tag in one piece
      const more = [!had && !rate && curveText(o.curve), !end && ends].filter(Boolean).join(" ")
      if (more) splices.push({ at: tagNode(m).end, end: tagNode(m).end, text: ` ${more}` })
    }
    setProp(el, "durationInFrames", Math.max(1, Math.round(o.frames)), splices)
    return apply(src, splices)
  }
  if (o.op === "speed") {
    if (!(o.speed > 0)) throw new Error("a speed is more than 0")
    const media = mediaIn(el)
    if (!media.length) throw new Error("this sequence holds no footage to speed up: its pace is its own code's")
    if (media.some((m) => curveIn(m) !== undefined)) throw new Error("its footage plays by a speed curve: take the curve off to give it one speed")
    const was = rateOf(el)
    if (was === undefined || Number.isNaN(was)) throw new Error("its footage's playbackRate is set in code or differs from clip to clip, so the timeline can't rewrite it")
    // each clip at the new rate, and the sequence as long as the same footage now takes
    for (const m of media) setProp(m, "playbackRate", o.speed, splices)
    setProp(el, "durationInFrames", Math.max(1, Math.round(((s.to - s.from) * was) / o.speed)), splices)
    return apply(src, splices)
  }
  if (o.op === "nudge") {
    const l = o.look
    for (const k of STILL) if (l[k] !== undefined && !Number.isFinite(l[k])) throw new Error(`${k} is a number`)
    if (l.scale !== undefined && !(l.scale > 0)) throw new Error("a scale is above 0")
    if (l.crop !== undefined && (l.crop.length !== 4 || l.crop.some((v) => !(v >= 0 && v <= 0.9)))) throw new Error("a crop is four shares, left, top, right and bottom, each from 0 to 0.9")
    const wrong = (l.mask && maskError(l.mask)) || (l.chroma && chromaError(l.chroma)) || (l.adjust && adjustError(l.adjust)) || (l.blend !== undefined && !(BLEND_KINDS as string[]).includes(l.blend) && `a blend is one of ${BLEND_KINDS.join(", ")}`)
    if (wrong) throw new Error(wrong)
    const two = (v: number) => Math.round(v * 1000) / 1000
    // each prop as text, or none where it is at its plain value
    const want: Record<string, string | undefined> = {
      ...Object.fromEntries(STILL.map((k) => [k, l[k] !== undefined && two(l[k]!) !== PLAIN[k] ? `${k}={${two(l[k]!)}}` : undefined])),
      mirror: l.mirror ? "mirror" : undefined,
      crop: l.crop?.some((v) => v > 0) ? `crop={[${l.crop.map(two).join(", ")}]}` : undefined,
      mask: l.mask ? `mask=${objectText(l.mask, MASK_KEYS)}` : undefined,
      blend: l.blend && l.blend !== "normal" ? `blend="${l.blend}"` : undefined,
      chroma: l.chroma ? `chroma=${objectText(l.chroma, KEY_KEYS)}` : undefined,
      adjust: l.adjust && Object.values(l.adjust).some((v) => v) ? `adjust=${objectText(l.adjust, ADJUST_KINDS)}` : undefined,
    }
    const nudge = nudgeIn(el)
    if (nudge) {
      const { coded } = lookOf(nudge)
      const tag = nudge.openingElement.tagName
      const more: string[] = []
      for (const [k, text] of Object.entries(want)) {
        const a = attrsOf(nudge).find((x) => x.name.getText() === k)
        if (coded.includes(k)) {
          if (text !== undefined) throw new Error(`this part's ${k} is set in code, so the timeline can't rewrite it`)
          continue
        }
        if (a) splices.push({ at: text === undefined ? a.getFullStart() : a.getStart(), end: a.end, text: text ?? "" })
        else if (text !== undefined) more.push(text)
      }
      if (more.length) splices.push({ at: tag.end, end: tag.end, text: ` ${more.join(" ")}` })
      return apply(src, splices)
    }
    const props = Object.values(want).filter((x): x is string => x !== undefined)
    if (!props.length) return src
    // everything the sequence holds, inside one <Nudge> (inside its <Transition>, which stays the outer wrapper)
    const holder = transitionIn(el) ?? el
    if (!ts.isJsxElement(holder)) throw new Error("a sequence with nothing in it has nothing to place")
    const open = holder.openingElement.end, close = holder.closingElement.getStart()
    return importing(apply(src, [{ at: open, end: open, text: `<Nudge ${props.join(" ")}>` }, { at: close, end: close, text: "</Nudge>" }]), "Nudge")
  }
  if (o.op === "keys") {
    const any = Object.values(o.keys).some((ks) => ks.length)
    const nudge = nudgeIn(el)
    if (nudge) {
      if (keysOf(nudge) === null) throw new Error("this part's keys are set in code, so the timeline can't rewrite them")
      const a = attrsOf(nudge).find((x) => x.name.getText() === "keys")
      const tag = nudge.openingElement.tagName
      // re-written in place; with no key left the prop goes
      if (a) splices.push({ at: any ? a.getStart() : a.getFullStart(), end: a.end, text: any ? keysText(o.keys) : "" })
      else if (any) splices.push({ at: tag.end, end: tag.end, text: ` ${keysText(o.keys)}` })
      return apply(src, splices)
    }
    if (!any) return src
    // everything the sequence holds, inside one <Nudge> (inside its <Transition>, which stays the outer wrapper)
    const holder = transitionIn(el) ?? el
    if (!ts.isJsxElement(holder)) throw new Error("a sequence with nothing in it has nothing to key")
    const open = holder.openingElement.end, close = holder.closingElement.getStart()
    return importing(apply(src, [{ at: open, end: open, text: `<Nudge ${keysText(o.keys)}>` }, { at: close, end: close, text: "</Nudge>" }]), "Nudge")
  }
  if (o.op === "split") {
    const at = Math.round(o.at)
    if (!(at > s.from && at < s.to)) throw new Error("the playhead isn't inside that clip")
    if (mediaIn(el).some((m) => curveIn(m) === null || (curveIn(m) && !(((numberProp(m, endKey(m)) ?? NaN) - (numberProp(m, startKey(m)) ?? 0)) > 0)))) throw new Error("its footage's speed curve, or where the curve ends, is set in code, so the timeline can't cut it in two")
    const second = secondHalf(src, el, at - s.base, s.to - at, at - s.from)
    setProp(el, "durationInFrames", at - s.from, splices)
    // footage under a speed curve: the first half ends where the curve had got to, and plays by that much of it
    for (const m of mediaIn(el)) {
      const curve = curveIn(m)
      if (!curve) continue
      const start = numberProp(m, startKey(m)) ?? 0
      const cut = curveCut(curve, numberProp(m, endKey(m))! - start, at - s.from)
      setProp(m, endKey(m), start + cut.source, splices)
      setCurve(m, cut.first, splices)
    }
    // the second half right after the first, on a line of its own at the same indent
    const line = src.lastIndexOf("\n", el.getStart())
    const indent = src.slice(line + 1, el.getStart()).match(/^\s*/)?.[0] ?? ""
    const inJsx = ts.isJsxElement(el.parent) || ts.isJsxFragment(el.parent)
    if (!inJsx) throw new Error("only a sequence inside other JSX can be split here; wrap it in <>…</> first")
    splices.push({ at: el.end, end: el.end, text: `\n${indent}${second}` })
    return apply(src, splices)
  }
  // delete: gone with its line when it has one to itself; a lone return value becomes null
  const inJsx = ts.isJsxElement(el.parent) || ts.isJsxFragment(el.parent)
  if (!inJsx) return apply(src, [{ at: el.getStart(), end: el.end, text: "null" }])
  const lineStart = src.lastIndexOf("\n", el.getStart() - 1) + 1
  const lineEnd = src.indexOf("\n", el.end)
  const alone = !src.slice(lineStart, el.getStart()).trim() && !src.slice(el.end, lineEnd < 0 ? src.length : lineEnd).trim()
  return apply(src, [alone ? { at: lineStart, end: lineEnd < 0 ? src.length : lineEnd + 1, text: "" } : { at: el.getStart(), end: el.end, text: "" }])
}

/** The composition with the strip's operations applied in order. */
export function withSequences(src: string, ops: SeqOp[]): string {
  return ops.reduce(applyOne, src)
}
