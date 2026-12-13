// Hand edits written back to the composition (docs/craft-system.md, L). The TSX stays the truth: the timeline's
// segments become the <Composition edit={{ segments }}> prop, a caption moved on the picture becomes <Nudge x y>
// around the element that holds its words, and a game's retuned value is its top-level constant's new literal. Each
// edit is written as the next version's file (NAME-v2.tsx, ...), never over the last.
import { execFile } from "node:child_process"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { beside } from "./frames.ts"
import { elements, parse, tagName, walk, type Jsx, importing } from "./jsx.ts"
import { pcm } from "./media.ts"
import { nextName, render, resolve, type Rendered } from "./make.ts"
import { renderFile } from "./paths.ts"
import { opsInComposition, withMoves, type PartEdit } from "./parts.ts"
import { withSequences, type SeqOp } from "./sequences.ts"
import { withNotes, type NoteEdit } from "./music.ts"
import { withClips, type ClipEdit } from "./clips.ts"
import { withBusGains } from "./buses.ts"
import { withLines, type LineEdit } from "./lines.ts"
import { withMidiFiles, type MidiImport } from "./midi.ts"
import { opsInMedia } from "./media-in.ts"

export type Segments = [number, number][]
export interface NudgeEdit {
  /** the words the caption shows, as the render's manifest has them */
  text: string
  /** where the render's source stamps say it was drawn (docs/editing.feature E2): the JSX's place ("promo.tsx:12:7")
   *  and the uses of the composition's components it was drawn in, nearest first. The move is written at the first of
   *  these in the composition's own file: the element itself, or that use of the component that drew it */
  src?: string[]
  x: number
  y: number
  /** times the size it has in the render as it stands (1: unchanged) */
  scale?: number
  /** times the opacity it has in the render as it stands (1: unchanged) */
  opacity?: number
}
export interface HandEdit {
  /** the version file this sitting already started (sitting.ts in the page): the edit is written into it, not a new one */
  into?: string
  segments?: Segments
  nudges?: NudgeEdit[]
  tune?: Record<string, number>
  /** the frame a retune takes effect from: the game simulates as before up to it and retuned after */
  from?: number
  /** <Ad>'s parts moved or trimmed on the strip: each one's new span, in frames of the render as it stands */
  parts?: PartEdit[]
  /** a composition's <Sequence>s moved, trimmed, split or deleted on the strip, in order (sequences.ts; render frames) */
  sequences?: SeqOp[]
  /** a listen item's notes changed on the piano roll (host/music.ts) */
  notes?: NoteEdit[]
  /** a listen item's clips moved, trimmed or re-gained on its tracks (host/clips.ts) */
  clips?: ClipEdit[]
  /** a listen item's buses set on its faders, in dB (host/buses.ts) */
  buses?: Record<string, number>
  /** a listen item's lines reworded on its tracks (host/lines.ts) */
  lines?: LineEdit[]
  /** .mid files imported into a listen item's parts (host/midi.ts) */
  midi?: MidiImport[]
}

interface Splice {
  at: number
  end: number
  text: string
}
const apply = (src: string, splices: Splice[]) =>
  [...splices].sort((a, b) => b.at - a.at).reduce((s, x) => s.slice(0, x.at) + x.text + s.slice(x.end), src)



/** The registered <Composition>'s `edit` prop set to these segments (replacing any it had). */
export function withSegments(src: string, segments: Segments): string {
  const file = parse(src)
  let comp: ts.JsxSelfClosingElement | ts.JsxOpeningElement | undefined
  walk(file, (n) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === "Composition") comp ??= n
  })
  if (!comp) throw new Error("no <Composition> to put the edit on")
  const prop = `edit={{ segments: ${JSON.stringify(segments)} }}`
  const old = comp.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "edit")
  if (old) return apply(src, [{ at: old.getStart(), end: old.end, text: prop }])
  const end = comp.attributes.end
  return apply(src, [{ at: end, end, text: ` ${prop}` }])
}

/** The segments a composition's `edit` prop already cuts it to, if it has one. */
export function segmentsOf(src: string): Segments | undefined {
  const m = src.match(/edit=\{\{\s*segments:\s*(\[[\d\s,[\]]*\])\s*\}\}/)
  return m ? (JSON.parse(m[1]) as Segments) : undefined
}

/** a draft's long side, in px: a draft is drawn at the scale that brings the composition to it */
const DRAFT_LONG = 960

/** The first <Composition>'s width and height, where they are written as numbers. */
export function compositionSize(src: string): [number, number] | undefined {
  let comp: ts.JsxSelfClosingElement | ts.JsxOpeningElement | undefined
  walk(parse(src), (n) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === "Composition") comp ??= n
  })
  const num = (name: string) => {
    const a = comp?.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name)
    const e = a && ts.isJsxAttribute(a) && a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
    return e && ts.isNumericLiteral(e) ? Number(e.text) : undefined
  }
  const [w, h] = [num("width"), num("height")]
  return w && h ? [w, h] : undefined
}

/** The scale a draft of `src` is drawn at (raea docs/lightspeed.feature PF4): its long side brought to DRAFT_LONG
 *  px, never larger than it is and never under a quarter; half where its size isn't written as numbers.
 *  RAEA_DRAFT_SCALE (above 0, at most 1) sets it instead: 1 draws drafts at full size. */
export function draftScale(src: string): number {
  const env = Number(process.env.RAEA_DRAFT_SCALE)
  if (env > 0 && env <= 1) return env
  const size = compositionSize(src)
  if (!size) return 0.5
  return Math.round(Math.min(1, Math.max(0.25, DRAFT_LONG / Math.max(...size))) * 1000) / 1000
}

/** The first <Composition> drawn at `scale` of its size, its `edit` prop's scale (raea's SDK lays it out at its own
 *  size and draws it smaller, so a 3D view traces fewer pixels): a draft's, never written into a person's file. A
 *  scale of 1, or an `edit` written some other way than an object, leaves the source as it is. */
export function withDraftScale(src: string, scale = draftScale(src)): string {
  if (!(scale > 0 && scale < 1)) return src
  let comp: ts.JsxSelfClosingElement | ts.JsxOpeningElement | undefined
  walk(parse(src), (n) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === "Composition") comp ??= n
  })
  if (!comp) return src
  const old = comp.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "edit")
  if (!old) return apply(src, [{ at: comp.attributes.end, end: comp.attributes.end, text: ` edit={{ scale: ${scale} }}` }])
  const obj = ts.isJsxAttribute(old) && old.initializer && ts.isJsxExpression(old.initializer) ? old.initializer.expression : undefined
  if (!obj || !ts.isObjectLiteralExpression(obj)) return src
  const prev = obj.properties.find((p) => p.name?.getText() === "scale")
  if (prev) return apply(src, [{ at: prev.getStart(), end: prev.end, text: `scale: ${scale}` }])
  const at = obj.getStart() + 1
  return apply(src, [{ at, end: at, text: ` scale: ${scale},` }])
}

/** A cut made on a render that was already cut: the new segments are frames of the old cut, so each is mapped back
 *  through the old segments to the composition's own frames (one new segment can span several old ones). */
export function compose(old: Segments, cut: Segments): Segments {
  const out: Segments = []
  for (const [x, y] of cut) {
    let n = 0
    for (const [a, b] of old) {
      const lo = Math.max(x, n)
      const hi = Math.min(y, n + b - a)
      if (lo < hi) {
        const s: [number, number] = [a + lo - n, a + hi - n]
        const last = out.at(-1)
        if (last && last[1] === s[0]) last[1] = s[1]
        else out.push(s)
      }
      n += b - a
    }
  }
  return out
}

/** The transcript in the cut's time: each word that survives the cut, moved to where it plays. */
export function cutWords(words: { text: string; start: number; end: number }[], segs: Segments, fps: number) {
  const out: typeof words = []
  for (const w of words) {
    let n = 0
    for (const [a, b] of segs) {
      const f = Math.round(w.start * fps)
      if (f >= a && f < b) {
        const start = (n + f - a) / fps
        out.push({ text: w.text, start: Math.round(start * 1000) / 1000, end: Math.round(Math.min(start + (w.end - w.start), (n + b - a) / fps) * 1000) / 1000 })
        break
      }
      n += b - a
    }
  }
  return out
}

/** A <Nudge> opening tag with only what differs from as-is: x and y in whole pixels, scale and opacity to 1/100. */
function nudgeTag(v: { x: number; y: number; scale: number; rotate: number; opacity: number }): string {
  const r = (n: number, d: number) => Math.round(n * d) / d
  const attrs = [
    `x={${Math.round(v.x)}}`,
    `y={${Math.round(v.y)}}`,
    r(v.scale, 100) !== 1 && `scale={${r(v.scale, 100)}}`,
    r(v.rotate, 10) !== 0 && `rotate={${r(v.rotate, 10)}}`,
    r(v.opacity, 100) !== 1 && `opacity={${Math.min(1, Math.max(0, r(v.opacity, 100)))}}`,
  ].filter(Boolean)
  return `<Nudge ${attrs.join(" ")}>`
}

/** The element a stamped text names in `src`, the composition file `name` ("promo.tsx"), as its place in elements():
 *  the first of its stamps in this file (the JSX itself when it's written here, else the use of the component that
 *  drew it). Undefined when none is in this file. */
export function stampedElement(src: string, name: string, stamps: string[]): number | undefined {
  const file = parse(src)
  const list = elements(file)
  for (const s of stamps) {
    const m = /^(.*):(\d+):(\d+)$/.exec(s)
    if (!m || m[1] !== name) continue
    const [line, col] = [Number(m[2]) - 1, Number(m[3]) - 1]
    const i = list.findIndex((el) => {
      const p = file.getLineAndCharacterOfPosition(el.getStart())
      return p.line === line && p.character === col
    })
    if (i >= 0) return i
  }
  return undefined
}

/** Each placed caption: the element holding its words wrapped in <Nudge x y scale opacity>, or its Nudge re-written.
 *  `name` is the composition file's ("promo.tsx"); `at`, by the nudge's index, the element its stamps named in the file as
 *  rendered (stampedElement). A nudge with no stamps is found by its words. */
export function withNudges(src: string, nudges: NudgeEdit[], name = "", at: (number | undefined)[] = []): string {
  let out = src
  for (const [k, n] of nudges.entries()) {
    const file = parse(out)
    let el: Jsx | undefined = at[k] === undefined ? undefined : elements(file)[at[k]]
    if (!el && n.src?.length && at[k] === undefined && !n.src.some((s) => s.startsWith(`${name}:`)))
      throw new Error(`“${n.text}” is drawn by a component file (${n.src[0].replace(/:\d+:\d+$/, "")}); move it there, on its own page`)
    walk(file, (node) => {
      if (el) return
      if (ts.isJsxText(node) && node.text.trim() === n.text && ts.isJsxElement(node.parent)) el = node.parent
      if (ts.isStringLiteral(node) && node.text === n.text && ts.isJsxAttribute(node.parent)) {
        const owner = node.parent.parent.parent
        el = ts.isJsxOpeningElement(owner) ? (owner.parent as ts.JsxElement) : (owner as ts.JsxSelfClosingElement)
      }
    })
    if (!el) throw new Error(`“${n.text}” isn't written out in the composition, so it can't be moved by hand yet; move it in the code`)
    const holder = el.parent
    if (ts.isJsxElement(holder) && tagName(holder) === "Nudge") {
      const attrs = holder.openingElement.attributes
      const num = (k: string, or: number) => {
        const a = attrs.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === k)
        const e = a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
        const v = e ? Number(e.getText()) : NaN
        return Number.isFinite(v) ? v : or
      }
      // the move adds to the one written; size and fade are times what's written, as the editor measures from the render
      const text = nudgeTag({ x: num("x", 0) + n.x, y: num("y", 0) + n.y, scale: num("scale", 1) * (n.scale ?? 1), rotate: num("rotate", 0), opacity: num("opacity", 1) * (n.opacity ?? 1) })
      out = apply(out, [{ at: holder.openingElement.getStart(), end: holder.openingElement.end, text }])
    } else {
      const body = el.getText()
      out = apply(out, [{ at: el.getStart(), end: el.end, text: `${nudgeTag({ x: n.x, y: n.y, scale: n.scale ?? 1, rotate: 0, opacity: n.opacity ?? 1 })}${body}</Nudge>` }])
      out = importing(out, "Nudge")
    }
  }
  return out
}

/** A game's tunables: its top-level `const NAME = number` lines (exported or not). */
export function tunables(src: string): { name: string; value: number }[] {
  return parse(src).statements.flatMap((s) =>
    ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const
      ? s.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) && d.initializer && ts.isNumericLiteral(d.initializer) ? [{ name: d.name.text, value: Number(d.initializer.text) }] : []))
      : [],
  )
}

/** Each named constant's literal replaced with its new value. */
export function withTune(src: string, tune: Record<string, number>): string {
  const splices: Splice[] = []
  for (const s of parse(src).statements) {
    if (!ts.isVariableStatement(s)) continue
    for (const d of s.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.name.text in tune && d.initializer && ts.isNumericLiteral(d.initializer)) {
        splices.push({ at: d.initializer.getStart(), end: d.initializer.end, text: String(tune[d.name.text]) })
      }
    }
  }
  const missing = Object.keys(tune).filter((k) => !tunables(src).some((t) => t.name === k))
  if (missing.length) throw new Error(`no top-level number named ${missing.join(", ")}`)
  return apply(src, splices)
}

/** The next version's file name that isn't taken yet (a polish and a hand edit can both make versions). */
export function freeName(tsx: string): string {
  let next = nextName(tsx)
  while (existsSync(next)) next = nextName(next)
  return next
}

/** A retune that takes effect from a frame: inside the game's step (any function with a `frame` parameter, or the
 *  third parameter of one named `step`), each tuned name becomes `(frame < FROM ? old : new)`, so the fold makes the
 *  same states up to that frame and the retuned ones after; the top-level values become the new ones for the rest. */
export function withTuneFrom(src: string, tune: Record<string, number>, from: number): string {
  const old = Object.fromEntries(tunables(src).map((t) => [t.name, t.value]))
  const splices: Splice[] = []
  const file = parse(src)
  walk(file, (n) => {
    if (!(ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)) || !n.body) return
    const names = n.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : ""))
    const fr = names.includes("frame") ? "frame" : ts.isFunctionDeclaration(n) && n.name?.text === "step" ? names[2] : undefined
    if (!fr) return
    walk(n.body, (r) => {
      if (!ts.isIdentifier(r) || !(r.text in tune) || !(r.text in old)) return
      const p = r.parent
      // a property name or a declaration of the same name is not a use of the constant
      if ((ts.isPropertyAccessExpression(p) && p.name === r) || (ts.isPropertyAssignment(p) && p.name === r) || (ts.isVariableDeclaration(p) && p.name === r) || ts.isParameter(p)) return
      if (ts.isShorthandPropertyAssignment(p)) {
        splices.push({ at: r.getStart(), end: r.end, text: `${r.text}: (${fr} < ${from} ? ${old[r.text]} : ${tune[r.text]})` })
        return
      }
      splices.push({ at: r.getStart(), end: r.end, text: `(${fr} < ${from} ? ${old[r.text]} : ${tune[r.text]})` })
    })
  })
  return withTune(apply(src, splices), tune)
}

/** The hand edit applied to the file's source, without writing it anywhere (writeEdit; the editor's drafts, draft.ts). */
export function editedSource(at: string, e: HandEdit): string {
  const tsx = resolve(at)
  let src = readFileSync(tsx, "utf8")
  const pristine = src
  // the parts first: their moves are in the render's time as it stands, which the old cut still gives
  if (e.parts?.length) src = withMoves(tsx, src, e.parts)
  if (e.notes?.length) src = withNotes(src, e.notes)
  if (e.clips?.length) src = withClips(src, e.clips)
  if (e.buses && Object.keys(e.buses).length) src = withBusGains(src, e.buses)
  if (e.lines?.length) src = withLines(src, e.lines)
  if (e.midi?.length) src = withMidiFiles(src, e.midi)
  const old = segmentsOf(src)
  if (e.segments) src = withSegments(src, old ? compose(old, e.segments) : e.segments)
  if (e.nudges?.length) {
    // the stamps name places in the file as it was rendered: found there, before the edits above move anything
    const as = path.basename(tsx)
    src = withNudges(src, e.nudges, as, e.nudges.map((n) => (n.src?.length ? stampedElement(pristine, as, n.src) : undefined)))
  }
  // after the moves on the picture: a split or delete changes which elements there are, and the moves' places were found
  // in the file as rendered (Nudges aren't counted, so the operations' places are as the strip read them)
  if (e.sequences?.length) src = withSequences(src, opsInComposition(segmentsOf(src), opsInMedia(tsx, e.sequences)))
  if (e.tune && Object.keys(e.tune).length) src = e.from && e.from > 0 ? withTuneFrom(src, e.tune, Math.round(e.from)) : withTune(src, e.tune)
  return src
}

/** The hand edit written as the next version's file beside this one; returns its path. Segments are frames of the
 *  render as it stands, so a file already cut has the new cut composed with its old one. */
/** A version file a sitting started from `base`: beside it, named as one of its versions, never `base` itself. */
export function sittingFile(base: string, into: string): string {
  const b = resolve(base)
  const f = resolve(into)
  const stem = path.basename(b, ".tsx").replace(/-v\d+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  if (f === b || path.dirname(f) !== path.dirname(b) || !new RegExp(`^${stem}-v\\d+\\.tsx$`).test(path.basename(f)))
    throw new Error(`${path.basename(f)} isn't a version of ${path.basename(b)}`)
  return f
}

/** The sitting's working version: the whole edit so far, from `base`, written into the file it started (or a new one). */
export function writeSitting(base: string, e: HandEdit): string {
  const src = editedSource(base, e)
  const f = e.into ? sittingFile(base, e.into) : freeName(resolve(base))
  writeFileSync(f, src)
  return f
}

/** Takes back a sitting: its version file goes, unless it has been rendered (then it's a version like any other). */
export function discardSitting(base: string, into: string): { removed: string } {
  const f = sittingFile(base, into)
  if (renderFile(f, ".mp4")) throw new Error(`${path.basename(f)} has been rendered; it stays as a version`)
  rmSync(f, { force: true })
  return { removed: f }
}

export function writeEdit(at: string, e: HandEdit): string {
  const src = editedSource(at, e)
  const next = freeName(resolve(at))
  writeFileSync(next, src)
  console.log(`[edit] wrote ${next.split("/").pop()}`)
  return next
}

/** A hand edit rendered: the next version written and rendered, with the transcript beside the render moved into the
 *  cut's time (the composition's word() cues keep the uncut transcript). */
export async function editAndRender(at: string, e: HandEdit & { input?: string }): Promise<Rendered & { tsx: string }> {
  // the edit encodes as the version it came from did; unknown (a render made elsewhere) goes through x264, which
  // keeps dark material clean on the dev host
  const made = renderFile(resolve(at), ".make.json")
  const x264 = made ? (JSON.parse(readFileSync(made, "utf8")) as { x264: boolean }).x264 : true
  const next = e.into ? writeSitting(at, e) : writeEdit(at, e)
  const out = await render(next, { input: e.input, x264 })
  const segs = segmentsOf(readFileSync(next, "utf8"))
  if (segs && out.words) {
    const fps = (JSON.parse(readFileSync(out.manifest, "utf8")) as { fps: number }).fps
    const words = JSON.parse(readFileSync(out.words, "utf8")) as { text: string; start: number; end: number }[]
    writeFileSync(path.join(path.dirname(out.file), `${path.basename(next, ".tsx")}.words.json`), JSON.stringify(cutWords(words, segs, fps)))
  }
  return { ...out, tsx: next }
}

/** The sound's loudness for the strip: one value 0..1 a frame (the frame's peak, square-rooted so quiet speech shows). */
export async function peaks(file: string, fps: number): Promise<number[]> {
  const out = await pcm(file, 8000)
  const per = Math.round(8000 / fps)
  const vals: number[] = []
  for (let i = 0; i < out.length; i += per) {
    let m = 0
    for (let j = i; j < Math.min(out.length, i + per); j++) m = Math.max(m, Math.abs(out[j]))
    vals.push(Math.sqrt(Math.min(1, m)))
  }
  return vals.map((v) => Math.round(v * 100) / 100)
}

/** Where the render's scenes change (`raea media cuts`: ffmpeg's scene score), in seconds, made once beside the render
 *  (NAME.cuts.json). The strip starts with one clip per scene. */
export async function scenes(file: string): Promise<number[]> {
  const out = beside(file, ".cuts.json")
  if (existsSync(out)) return JSON.parse(readFileSync(out, "utf8")) as number[]
  const raw = await new Promise<string>((ok, fail) => execFile(process.env.RAEA_BIN ?? "raea", ["media", "cuts", file], { maxBuffer: 8 << 20 }, (err, o) => (err ? fail(err) : ok(o))))
  const cuts = (JSON.parse(raw.slice(raw.indexOf("{"))) as { cuts: { at: number }[] }).cuts.map((c) => c.at)
  writeFileSync(out, JSON.stringify(cuts))
  return cuts
}
