// A composition's parts on the watch item's strip (docs/craft-system.md, L; docs/handoff/feed.md, Next): the host
// reads <Ad>'s children from the TSX, lays them out on the take's words or the bed's beats as the render did
// (raea's layout.ts), and writes a part the person moved or trimmed back as its cue props, so the next
// version's file says it in the composition's own terms (beat/untilBeat, say/until, or from/seconds).
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { segmentsOf } from "./edit.ts"
// the SDK's own layout and phrase finder: the lane is the render's layout, not a copy of it
import { layout, PARTS, READ, type Timing as Cue, type Word } from "../../../examples/parts/reel/layout.ts"
import { findPhrase as find } from "../../../sdk/video/src/phrase.ts"
import { resolve as resolveAt } from "./make.ts"
import { sequencesOf, withSequences, type SeqOp } from "./sequences.ts"
import { opsInMedia } from "./media-in.ts"

/** a word as findPhrase matches it: letters and digits only */
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

/** a part of <Ad> as the composition writes it */
export interface PartSource {
  /** its place among <Ad>'s children */
  i: number
  name: string
  cue: Cue
  /** the part's first words, for its label on the strip */
  label: string
  /** a cue prop that isn't a literal (a variable, an expression): the strip shows it but can't move it */
  locked?: string
}
/** a part laid out: frames of the composition */
export interface PartSpan extends PartSource {
  from: number
  to: number
  lane?: number
  /** how its cue is said: on the bed's beats, on the take's words, or in frames */
  by: "beat" | "word" | "frame"
}
export interface PartsOf {
  fps: number
  total: number
  parts: PartSpan[]
  /** what a part's start snaps to, in frames: the beats, or each word's start */
  snaps: number[]
  /** what its end snaps to: the beats, or each word's end */
  ends: number[]
  /** the shortest a part on the beats may be up, in frames */
  floor: number
  /** parts cued with something other than literals: laid out by the render, but not here */
  locked: PartSource[]
  error?: string
  /** what the clips are: <Ad>'s parts, or (a composition with no <Ad>) its <Sequence>s, which split and delete too */
  mode?: "parts" | "sequences"
  /** the sequences' lanes (nested ones below their parent): a part's `lane` */
  lanes?: number
}
/** a part moved or trimmed on the strip: its new span in the composition's frames */
export interface PartEdit {
  i: number
  from: number
  to: number
}

const CUE = ["say", "occurrence", "until", "from", "seconds", "beat", "untilBeat"] as const
const LABEL = ["text", "title", "big", "name", "label"]

const parse = (src: string) => ts.createSourceFile("parts.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

function walk(node: ts.Node, f: (n: ts.Node) => void) {
  f(node)
  node.forEachChild((c) => walk(c, f))
}

const attrsOf = (n: ts.JsxElement | ts.JsxSelfClosingElement) => (ts.isJsxElement(n) ? n.openingElement : n).attributes
const tagOf = (n: ts.JsxElement | ts.JsxSelfClosingElement) => (ts.isJsxElement(n) ? n.openingElement.tagName : n.tagName).getText()

/** an attribute's literal value, or why it has none */
function literal(a: ts.JsxAttribute): { value?: string | number | boolean; not?: string } {
  const v = a.initializer
  if (!v) return { value: true }
  if (ts.isStringLiteral(v)) return { value: v.text }
  if (ts.isJsxExpression(v) && v.expression) {
    const e = v.expression
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { value: e.text }
    if (ts.isNumericLiteral(e)) return { value: Number(e.text) }
    if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) return { value: -Number(e.operand.text) }
    if (e.kind === ts.SyntaxKind.TrueKeyword || e.kind === ts.SyntaxKind.FalseKeyword) return { value: e.kind === ts.SyntaxKind.TrueKeyword }
    return { not: e.getText() }
  }
  return { not: v.getText() }
}

/** <Ad> and its children in order, the way React's Children.toArray sees them: a `{bed ? <Bed/> : null}` counts as
 *  the element it gives when the bed is there. */
function adOf(sf: ts.SourceFile) {
  let ad: ts.JsxElement | undefined
  walk(sf, (n) => {
    if (!ad && ts.isJsxElement(n) && tagOf(n) === "Ad") ad = n
  })
  if (!ad) return undefined
  const kids: (ts.JsxElement | ts.JsxSelfClosingElement)[] = []
  for (const c of ad.children) {
    if (ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) kids.push(c)
    else if (ts.isJsxExpression(c) && c.expression) {
      let e: ts.Expression = c.expression
      while (ts.isParenthesizedExpression(e)) e = e.expression
      if (ts.isConditionalExpression(e)) e = e.whenTrue
      else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) e = e.right
      while (ts.isParenthesizedExpression(e)) e = e.expression
      if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) kids.push(e)
    }
  }
  return { ad, kids }
}

/** <Ad>'s parts as the composition writes them. */
export function readParts(src: string): PartSource[] {
  const found = adOf(parse(src))
  if (!found) return []
  return found.kids.map((k, i) => {
    const cue: Cue = {}
    const props: Record<string, string | number | boolean> = {}
    let locked: string | undefined
    for (const a of attrsOf(k).properties) {
      if (!ts.isJsxAttribute(a)) continue
      const key = a.name.getText()
      const { value, not } = literal(a)
      if (value !== undefined) props[key] = value
      if ((CUE as readonly string[]).includes(key)) {
        if (not !== undefined) locked ??= `${key}={${not}}`
        else (cue as Record<string, unknown>)[key] = value
      }
      // a part that says its lines (Phrases) is placed by them when it has no cue: layout reads its text
      if (key === "text" && typeof value === "string" && PARTS[tagOf(k)]?.says) cue.text = value
    }
    const said = LABEL.map((k) => props[k]).find((v) => typeof v === "string") as string | undefined
    const label = (said ?? "").replace(/\*/g, "").split(" / ")[0].trim()
    return { i, name: tagOf(k), cue, label, ...(locked ? { locked } : {}) }
  })
}

/** What the composition's parts are laid out on: its words (words.json beside it), the bed's beats and its length
 *  (take.gen.ts's BEATS and FRAMES), and its fps. */
export function groundOf(tsx: string, src: string): { words: Word[]; beats: number[]; fps: number; total: number } {
  const dir = path.dirname(tsx)
  const wordsFile = path.join(dir, "words.json")
  const words = existsSync(wordsFile) ? (JSON.parse(readFileSync(wordsFile, "utf8")) as Word[]).filter((w) => typeof w.from === "number") : []
  const gen = path.join(dir, "take.gen.ts")
  const g = existsSync(gen) ? readFileSync(gen, "utf8") : ""
  const beats = JSON.parse(g.match(/export const BEATS = (\[[^\]]*\])/)?.[1] ?? "[]") as number[]
  const frames = Number(g.match(/export const FRAMES = (\d+)/)?.[1] ?? src.match(/durationInFrames=\{(\d+)\}/)?.[1] ?? 0)
  const fps = Number(src.match(/fps=\{(\d+(?:\.\d+)?)\}/)?.[1] ?? 30)
  return { words, beats, fps, total: frames }
}

/** A part placed by the lines it says (a Phrases with no cue of its own), which is placed on the words as `say` is */
const saysBy = (p: PartSource) => !!(PARTS[p.name]?.says && p.cue.text && p.cue.from === undefined && p.cue.beat === undefined)

/** The composition's parts laid out as the render lays them out. */
export function partsOf(tsx: string, src = readFileSync(tsx, "utf8")): PartsOf {
  const { words, beats, fps, total } = groundOf(tsx, src)
  const all = readParts(src)
  const read = all.filter((p) => !p.locked)
  const locked = all.filter((p) => p.locked && PARTS[p.name] && !["take", "captions", "sound"].includes(PARTS[p.name].kind))
  const base = { fps, total, locked, floor: Math.round(READ * fps), snaps: beats.length ? beats : words.map((w) => w.from), ends: beats.length ? beats : words.map((w) => w.to) }
  try {
    const { spans } = layout(find, read.map(({ i, name, cue }) => ({ i, name, cue })), words, beats, fps, total)
    const parts = read
      .filter((p) => spans.has(p.i) && ["band", "card", "full"].includes(PARTS[p.name]?.kind ?? ""))
      .map((p) => ({ ...p, ...spans.get(p.i)!, by: (p.cue.beat !== undefined ? "beat" : p.cue.say || saysBy(p) ? "word" : "frame") as PartSpan["by"] }))
    return { ...base, parts }
  } catch (e) {
    return { ...base, parts: [], error: (e as Error).message }
  }
}

/** the beat nearest a frame */
const nearest = (xs: readonly number[], f: number) => xs.reduce((best, x, n) => (Math.abs(x - f) < Math.abs(xs[best] - f) ? n : best), 0)

/** The shortest phrase from word `k` on that first comes there; else two words and which time they come there. */
function sayAt(words: Word[], k: number): { say: string; occurrence?: number } {
  const which = (say: string) => {
    for (let n = 1; ; n++) if (find(words, say, { occurrence: n }) === words[k].from) return n
  }
  // a word of three letters or fewer reads as nothing alone: two words at least then
  for (let len = norm(words[k].text).length > 3 ? 1 : 2; len <= 4 && k + len <= words.length; len++) {
    const say = words.slice(k, k + len).map((w) => w.text).join(" ")
    if (which(say) === 1) return { say }
  }
  const say = words.slice(k, Math.min(words.length, k + 2)).map((w) => w.text).join(" ")
  const n = which(say)
  return n === 1 ? { say } : { say, occurrence: n }
}

/** The shortest phrase ending on word `k` that, said after `from`, ends there (as `until` is read). */
function untilAt(words: Word[], k: number, from: number): string {
  for (let len = 1; len <= 4 && k - len + 1 >= 0; len++) {
    const until = words.slice(k - len + 1, k + 1).map((w) => w.text).join(" ")
    for (let n = 1; ; n++) {
      let at: number
      try {
        at = find(words, until, { occurrence: n, edge: "end" })
      } catch {
        break
      }
      if (at >= from) {
        if (at === words[k].to) return until
        break
      }
    }
  }
  return words.slice(Math.max(0, k - 3), k + 1).map((w) => w.text).join(" ")
}

/** A part's cue for a new span, in the terms it was cued in: beats stay beats, words stay words, frames stay frames. */
export function cueFor(p: PartSource, from: number, to: number, g: { words: Word[]; beats: number[]; fps: number; total: number }): Cue {
  if (p.cue.beat !== undefined && g.beats.length) {
    const beat = nearest(g.beats, from)
    const end = nearest(g.beats, to)
    // the last beat it's up for: it leaves where the next one starts, and through the end at the cut's last beat
    const untilBeat = to >= g.total ? g.beats.length - 1 : Math.max(beat, end - 1)
    return { beat, untilBeat }
  }
  if ((p.cue.say || saysBy(p)) && g.words.length) {
    const k = nearest(g.words.map((w) => w.from), from)
    const s = sayAt(g.words, k)
    const e = nearest(g.words.map((w) => w.to), to)
    return { ...s, until: untilAt(g.words, Math.max(k, e), g.words[k].from) }
  }
  return { from: Math.round(from), seconds: Math.round(((to - from) / g.fps) * 100) / 100 }
}

const jsx = (v: string | number) => (typeof v === "string" ? JSON.stringify(v) : `{${v}}`)

/** The composition with these parts' cue props rewritten for their new spans. A cue prop the new cue doesn't use is
 *  dropped (a say-cued part's `seconds`, an `occurrence` no longer needed); the part's other props are left as they
 *  are. A locked part is left alone. */
export function withParts(tsx: string, src: string, edits: PartEdit[]): string {
  const g = groundOf(tsx, src)
  const read = readParts(src)
  const found = adOf(parse(src))
  if (!found) throw new Error("the composition has no <Ad>: only parts inside it can be moved on the strip")
  const splices: { at: number; end: number; text: string }[] = []
  for (const e of edits) {
    const p = read[e.i]
    const k = found.kids[e.i]
    if (!p || !k) throw new Error(`no part ${e.i} in <Ad>`)
    if (p.locked) throw new Error(`<${p.name}> is cued with ${p.locked}, which the strip can't rewrite`)
    const cue = cueFor(p, e.from, e.to, g) as Record<string, string | number | undefined>
    const attrs = attrsOf(k).properties.filter(ts.isJsxAttribute)
    const old = attrs.filter((a) => (CUE as readonly string[]).includes(a.name.getText()))
    const text = CUE.filter((key) => cue[key] !== undefined).map((key) => `${key}=${jsx(cue[key]!)}`).join(" ")
    const tag = ts.isJsxElement(k) ? k.openingElement.tagName : k.tagName
    // the new cue where the old one began (right after the tag when it had none); the rest of the old cue goes,
    // each with the space before it
    if (old.length) {
      splices.push({ at: old[0].getStart(), end: old[0].end, text })
      for (const a of old.slice(1)) splices.push({ at: a.getFullStart(), end: a.end, text: "" })
    } else splices.push({ at: tag.end, end: tag.end, text: ` ${text}` })
  }
  return [...splices].sort((a, b) => b.at - a.at).reduce((s, x) => s.slice(0, x.at) + x.text + s.slice(x.end), src)
}

/** A composition frame in the render's time, when the composition plays a cut of itself (`edit={{ segments }}`): a
 *  frame cut out goes to the start of the next segment that plays. */
export function toRender(segs: [number, number][] | undefined, f: number): number {
  if (!segs) return f
  let out = 0
  for (const [a, b] of segs) {
    if (f < b) return out + Math.max(0, f - a)
    out += b - a
  }
  return out
}
/** A frame of the render back in the composition's time. */
export function toComposition(segs: [number, number][] | undefined, r: number): number {
  if (!segs) return r
  let out = 0
  for (const [a, b] of segs) {
    if (r < out + (b - a)) return a + (r - out)
    out += b - a
  }
  const last = segs[segs.length - 1]
  return last ? last[1] : r
}

/** A strip's sequence operations, made in the render's frames, in the composition's (its cut, `edit={{ segments }}`). */
export function opsInComposition(segs: [number, number][] | undefined, ops: SeqOp[]): SeqOp[] {
  return ops.map((o) => (o.op === "move" ? { ...o, from: toComposition(segs, o.from), to: toComposition(segs, o.to) } : o.op === "split" ? { ...o, at: toComposition(segs, o.at) } : o))
}

/** A composition with no <Ad>: its <Sequence>s as the strip's clips (sequences.ts), with the operations made so far. */
function sequencesFor(tsx: string, src: string, ops: SeqOp[], o: { media?: boolean } = {}): PartsOf {
  const segs = segmentsOf(src)
  let error: string | undefined
  let now = src
  try {
    now = withSequences(src, opsInComposition(segs, opsInMedia(tsx, ops)))
  } catch (e) {
    error = (e as Error).message
  }
  const { clips, fps, total } = sequencesOf(now, o)
  const parts = clips.map((c) => ({ ...c, cue: {}, ...(c.locked ? { label: `${c.label} (set in code)` } : {}), from: toRender(segs, c.from), to: toRender(segs, c.to) }))
  const edges = [...new Set([0, toRender(segs, total), ...parts.flatMap((p) => [p.from, p.to])])].sort((a, b) => a - b)
  return { fps, total: toRender(segs, total), parts, snaps: edges, ends: edges, floor: 1, locked: [], mode: "sequences", lanes: Math.max(0, ...clips.map((c) => c.lane + 1)), ...(error ? { error } : {}) }
}

/** The strip's parts (POST /host/parts): laid out as they are, or with moves the person made (frames of the render),
 *  in the render's time. A move that the layout refuses comes back as `error`. A composition with no <Ad> has its
 *  sequences instead, with `ops` (sequences.ts). */
export function partsFor(at: string, moves: PartEdit[] = [], ops: SeqOp[] = [], o: { media?: boolean } = {}): PartsOf {
  const tsx = resolveAt(at)
  let src = readFileSync(tsx, "utf8")
  if (!/<Ad\b/.test(src)) return sequencesFor(tsx, src, ops, o)
  const segs = segmentsOf(src)
  const inComposition = moves.map((m) => ({ i: m.i, from: toComposition(segs, m.from), to: toComposition(segs, m.to) }))
  try {
    if (inComposition.length) src = withParts(tsx, src, inComposition)
  } catch (e) {
    return { ...partsOf(tsx), error: (e as Error).message }
  }
  const got = partsOf(tsx, src)
  return {
    ...got,
    total: toRender(segs, got.total),
    snaps: [...new Set(got.snaps.map((f) => toRender(segs, f)))],
    ends: [...new Set(got.ends.map((f) => toRender(segs, f)))],
    parts: got.parts.map((p) => ({ ...p, from: toRender(segs, p.from), to: toRender(segs, p.to) })),
  }
}

/** The composition's parts moved as the person moved them (frames of the render), for the next version's file. */
export function withMoves(tsx: string, src: string, moves: PartEdit[]): string {
  const segs = segmentsOf(src)
  return withParts(tsx, src, moves.map((m) => ({ i: m.i, from: toComposition(segs, m.from), to: toComposition(segs, m.to) })))
}
