// A listen item's notes edited on the piano roll, written back into the composition (docs/handoff/feed.md, Next:
// tools on listen items, step 3). The render's manifest keys each note it played music:PART:pass:event:note
// (raea/music), so a note moved on the roll is its Part's event `event` moved, in every pass of a loop; the
// host finds that event in the TSX with the TypeScript compiler and rewrites its time, note, duration and velocity in
// the composition's own notation ("0:1:0", "8n", "F2"). A Sequence's steps take a new pitch only (their times are
// their places); a part made any other way is locked, and the error says which.
import ts from "typescript"

/** a note on the roll, in seconds of the render */
export interface RollNote {
  start: number
  length: number
  pitch: number
  velocity: number
}
/** one note changed on the roll: the manifest's key, and the note before and after (no `to`: removed) */
export interface NoteEdit {
  key: string
  from: RollNote
  to?: RollNote
}

interface Clock {
  bpm: number
  sig: [number, number]
}
const beatOf = (c: Clock) => 60 / c.bpm
const barOf = (c: Clock) => c.sig[0] * beatOf(c) * (4 / c.sig[1])

/** A Tone time in seconds, as raea/music's Transport reads it. */
export function seconds(c: Clock, t: string | number): number {
  if (typeof t === "number") return t
  const s = t.trim()
  let m = /^(-?\d+(?:\.\d+)?):(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(s)
  if (m) return Number(m[1]) * barOf(c) + Number(m[2]) * beatOf(c) * (4 / c.sig[1]) + (Number(m[3] ?? 0) * beatOf(c)) / 4
  m = /^(\d+(?:\.\d+)?)(n|t|m)(\.?)$/.exec(s)
  if (m) {
    const v = Number(m[1])
    let secs = m[2] === "m" ? v * barOf(c) : (4 / v) * beatOf(c)
    if (m[2] === "t") secs *= 2 / 3
    if (m[3] === ".") secs *= 1.5
    return secs
  }
  return parseFloat(s)
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-3
const r3 = (n: number) => Math.round(n * 1000) / 1000
/** a time written as the old one was: bars:beats:sixteenths for a position, a note value for a length when one fits */
function timeLike(c: Clock, old: ts.Expression | undefined, s: number, length = false): string {
  const was = old && ts.isStringLiteral(old) ? old.text : undefined
  if (length) {
    for (const v of ["1m", "2m", "2n", "4n", "8n", "16n", "32n", "2n.", "4n.", "8n.", "16n.", "4t", "8t", "16t"]) if (close(seconds(c, v), s)) return JSON.stringify(v)
    return String(r3(s))
  }
  if (was !== undefined && /:/.test(was)) {
    const bar = Math.floor(s / barOf(c) + 1e-9)
    const unit = beatOf(c) * (4 / c.sig[1])
    const beat = Math.floor((s - bar * barOf(c)) / unit + 1e-9)
    const six = r3((s - bar * barOf(c) - beat * unit) / (beatOf(c) / 4))
    return JSON.stringify(`${bar}:${beat}:${six}`)
  }
  return String(r3(s))
}

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
/** a pitch written as the old one was: a name ("F#2") for a name, else a MIDI number */
const pitchLike = (old: ts.Expression | undefined, midi: number) =>
  old && ts.isStringLiteral(old) ? JSON.stringify(`${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`) : String(midi)

/** the names raea/music's Part, Sequence and Transport go by in this file (`Sequence as Steps`) */
function musicNames(sf: ts.SourceFile): Record<string, "Part" | "Sequence" | "Transport"> {
  const out: Record<string, "Part" | "Sequence" | "Transport"> = {}
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !/\/music$/.test(st.moduleSpecifier.text)) continue
    const named = st.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    for (const el of named.elements) {
      const orig = (el.propertyName ?? el.name).text
      if (orig === "Part" || orig === "Sequence" || orig === "Transport") out[el.name.text] = orig
    }
  }
  return out
}

const prop = (o: ts.ObjectLiteralExpression, k: string) =>
  o.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === k)?.initializer

interface Found {
  kind: "Part" | "Sequence"
  node: ts.NewExpression
}
/** The composition's Transport and its parts by name (a part's `name` option). */
function read(src: string): { sf: ts.SourceFile; clock: Clock; parts: Map<string, Found> } {
  const sf = ts.createSourceFile("c.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const names = musicNames(sf)
  const clock: Clock = { bpm: 120, sig: [4, 4] }
  const parts = new Map<string, Found>()
  const visit = (n: ts.Node) => {
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && names[n.expression.text]) {
      const kind = names[n.expression.text]
      const args = n.arguments ?? ts.factory.createNodeArray()
      if (kind === "Transport") {
        const o = args[0]
        if (o && ts.isObjectLiteralExpression(o)) {
          const bpm = prop(o, "bpm")
          if (bpm && ts.isNumericLiteral(bpm)) clock.bpm = Number(bpm.text)
          const sig = prop(o, "timeSignature")
          if (sig && ts.isArrayLiteralExpression(sig) && sig.elements.every(ts.isNumericLiteral)) clock.sig = [Number((sig.elements[0] as ts.NumericLiteral).text), Number((sig.elements[1] as ts.NumericLiteral).text)]
          if (sig && ts.isNumericLiteral(sig)) clock.sig = [Number(sig.text), 4]
        }
      } else {
        // the options are the Part's third argument, the Sequence's fourth
        const o = args[kind === "Part" ? 2 : 3]
        const name = o && ts.isObjectLiteralExpression(o) ? prop(o, "name") : undefined
        if (name && ts.isStringLiteral(name)) parts.set(name.text, { kind, node: n })
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { sf, clock, parts }
}

type Splice = [start: number, end: number, text: string]
/** `key` set to `value` in an object literal: its value replaced, or the key added at its end */
function setProp(sf: ts.SourceFile, o: ts.ObjectLiteralExpression, key: string, value: string): Splice {
  const p = o.properties.find((x): x is ts.PropertyAssignment => ts.isPropertyAssignment(x) && ts.isIdentifier(x.name) && x.name.text === key)
  if (p) return [p.initializer.getStart(sf), p.initializer.getEnd(), value]
  const last = o.properties[o.properties.length - 1]
  return last ? [last.getEnd(), last.getEnd(), `, ${key}: ${value}`] : [o.getStart(sf) + 1, o.getStart(sf) + 1, ` ${key}: ${value} `]
}

/** The composition with the roll's note edits written into its parts. */
export function withNotes(src: string, edits: NoteEdit[]): string {
  const { sf, clock, parts } = read(src)
  const splices: Splice[] = []
  const removed = new Map<ts.ArrayLiteralExpression, Set<number>>()
  for (const e of edits) {
    const [, name, , ev, note] = e.key.split(":")
    const at = parts.get(name)
    if (!e.key.startsWith("music:") || !at) throw new Error(`the note ${e.key} isn't from a named Part or Sequence in this composition (give it {name: "..."} to edit it here)`)
    const args = at.node.arguments!
    const i = Number(ev)
    const j = Number(note)
    if (at.kind === "Sequence") {
      // a step's pitch only: its time is its place in the steps
      if (!e.to || !close(e.to.start, e.from.start) || !close(e.to.length, e.from.length) || !close(e.to.velocity, e.from.velocity))
        throw new Error(`<${name}> is a Sequence: its notes take a new pitch, not a new time, length or velocity (write it as a Part to move them)`)
      const steps = args[1]
      const flat: ts.Expression[] = []
      const walk = (a: ts.ArrayLiteralExpression) => a.elements.forEach((s) => (ts.isArrayLiteralExpression(s) ? walk(s) : s.kind !== ts.SyntaxKind.NullKeyword && flat.push(s)))
      if (!steps || !ts.isArrayLiteralExpression(steps)) throw new Error(`<${name}>'s steps aren't written out in the file`)
      walk(steps)
      const step = flat[i]
      if (!step) throw new Error(`<${name}> has no step ${i}`)
      splices.push([step.getStart(sf), step.getEnd(), pitchLike(step, e.to.pitch)])
      continue
    }
    const events = args[1]
    if (!events || !ts.isArrayLiteralExpression(events)) throw new Error(`<${name}>'s events aren't written out in the file`)
    const o = events.elements[i]
    if (!o || !ts.isObjectLiteralExpression(o)) throw new Error(`<${name}>'s event ${i} isn't written out in the file`)
    if (!e.to) {
      removed.set(events, (removed.get(events) ?? new Set()).add(i))
      continue
    }
    const time = prop(o, "time")
    const was = time ? seconds(clock, ts.isStringLiteral(time) ? time.text : Number((time as ts.NumericLiteral).text)) : 0
    if (!close(e.to.start, e.from.start)) splices.push(setProp(sf, o, "time", timeLike(clock, time, Math.max(0, was + e.to.start - e.from.start))))
    if (!close(e.to.length, e.from.length)) splices.push(setProp(sf, o, "duration", timeLike(clock, prop(o, "duration"), e.to.length, true)))
    // the manifest's velocity has the part's and <Music>'s gain in it: the event's own is scaled by the same ratio
    if (!close(e.to.velocity, e.from.velocity) && e.from.velocity > 0) {
      const v = prop(o, "velocity")
      const own = v && ts.isNumericLiteral(v) ? Number(v.text) : 0.8
      splices.push(setProp(sf, o, "velocity", String(r3(Math.min(1, Math.max(0, (own * e.to.velocity) / e.from.velocity))))))
    }
    if (e.to.pitch !== e.from.pitch) {
      const n = prop(o, "note")
      if (!n) throw new Error(`<${name}>'s event ${i} has no note`)
      const one = ts.isArrayLiteralExpression(n) ? n.elements[j] : n
      if (!one) throw new Error(`<${name}>'s event ${i} has no note ${j}`)
      splices.push([one.getStart(sf), one.getEnd(), pitchLike(one, e.to.pitch)])
    }
  }
  // a removed event goes with the comma after it
  for (const [arr, gone] of removed) {
    for (const i of gone) {
      const el = arr.elements[i]
      const next = arr.elements[i + 1]
      splices.push(next ? [el.getStart(sf), next.getStart(sf), ""] : [i > 0 ? arr.elements[i - 1].getEnd() : el.getStart(sf), el.getEnd(), ""])
    }
  }
  let out = src
  for (const [s, e, t] of splices.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e)
  return out
}

/** a note of a MIDI track, in seconds (sdk/audio/src/midi.ts) */
export interface MidiIn {
  midi: number
  time: number
  duration: number
  velocity: number
}
const r2 = (n: number) => Math.round(n * 100) / 100

/** A position as bars:beats:sixteenths when it falls on a sixteenth, else seconds. */
function position(c: Clock, s: number): string {
  const six = beatOf(c) / 4
  return close(Math.round(s / six) * six, s) ? timeLike(c, ts.factory.createStringLiteral("0:0:0"), s) : String(r3(s))
}

/** The composition with a named Part's events replaced by a MIDI track's notes (a chord where notes start together),
 *  written as bars:beats:sixteenths and note values where they fit; a looping Part loops over the bars they fill. */
export function withMidi(src: string, part: string, notes: MidiIn[]): string {
  const { sf, clock, parts } = read(src)
  const at = parts.get(part)
  if (!at) throw new Error(`no Part named "${part}" in this composition (give it {name: "${part}"} to import into it)`)
  if (at.kind === "Sequence") throw new Error(`<${part}> is a Sequence of steps: write it as a Part to import notes into it`)
  if (!notes.length) throw new Error("the MIDI track has no notes")
  const events = at.node.arguments![1]
  if (!events || !ts.isArrayLiteralExpression(events)) throw new Error(`<${part}>'s events aren't written out in the file`)
  const pitch = (m: number) => JSON.stringify(`${NAMES[m % 12]}${Math.floor(m / 12) - 1}`)
  // notes that start together and last as long are one event's chord
  const groups: MidiIn[][] = []
  for (const n of [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi)) {
    const g = groups[groups.length - 1]
    if (g && close(g[0].time, n.time) && close(g[0].duration, n.duration) && close(g[0].velocity, n.velocity)) g.push(n)
    else groups.push([n])
  }
  const ev = groups.map((g) => {
    const note = g.length > 1 ? `[${g.map((n) => pitch(n.midi)).join(", ")}]` : pitch(g[0].midi)
    // a MIDI velocity is in 127ths: the default 0.8 comes back as 0.803
    const vel = Math.abs(g[0].velocity - 0.8) < 0.5 / 127 ? "" : `, velocity: ${r2(g[0].velocity)}`
    return `{ time: ${position(clock, g[0].time)}, note: ${note}, duration: ${timeLike(clock, undefined, g[0].duration, true)}${vel} }`
  })
  const splices: Splice[] = [[events.getStart(sf), events.getEnd(), `[${ev.join(", ")}]`]]
  // a looping Part loops over the whole bars its new notes fill
  const opts = at.node.arguments![2]
  const loop = opts && ts.isObjectLiteralExpression(opts) ? prop(opts, "loop") : undefined
  if (loop && ts.isStringLiteral(loop)) {
    const end = Math.max(...notes.map((n) => n.time + n.duration))
    splices.push([loop.getStart(sf), loop.getEnd(), JSON.stringify(`${Math.max(1, Math.ceil(end / barOf(clock) - 1e-6))}m`)])
  }
  let out = src
  for (const [s, e, t] of splices.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e)
  return out
}

/** The composition's Transport: its tempo and time signature, for writing MIDI at them. */
export function clockOf(src: string): { bpm: number; timeSignature: [number, number] } {
  const { clock } = read(src)
  return { bpm: clock.bpm, timeSignature: clock.sig }
}
