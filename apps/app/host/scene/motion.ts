// A part's motion as its JSX declares it (raea docs/scene-feed.feature SF7): the x, y and z tracks of its `animate`
// prop (`animate={{ x: track({ 0: -2, 30: 0 }), y: { 0: 0, 30: 1 } }}`, raea/animation), read as a path of keys in the
// scene's space and written back key by key. A key is a point the part passes through at a frame; the inspector
// draws the path through them and moves a key as a spline's point is moved. Motion worked out in code (a frame's
// arithmetic, a spring) has no keys to move: it is drawn on from a note instead.
import { readFileSync } from "node:fs"
import ts from "typescript"
import { elementNode, remember } from "../preview/jsx.ts"
import { applyEdits, type Edit, numberOf } from "./place.ts"

export type Axis = "x" | "y" | "z"
const AXES: Axis[] = ["x", "y", "z"]

export interface Track {
  /** [frame, value] in frame order */
  keys: [number, number][]
  /** the curve between keys, when it is written as one name ("out-cubic" when nothing is written) */
  ease: string
}

export interface Motion {
  /** each axis its keys move the part along; an axis nothing animates is absent */
  tracks: Partial<Record<Axis, Track>>
  /** why there are none to move: nothing is declared, or what is there is computed */
  why?: string
}

const src = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

interface Found {
  /** the object literal holding the keys ({ 0: -2, 30: 0 }) */
  keys: ts.ObjectLiteralExpression
  ease: string
}

/** An axis's keys where they are written: track({...}, ease?) or a plain { frame: value } object. */
function trackOf(e: ts.Expression): Found | null {
  if (ts.isObjectLiteralExpression(e)) return { keys: e, ease: "out-cubic" }
  if (ts.isCallExpression(e) && e.expression.getText() === "track" && e.arguments[0] && ts.isObjectLiteralExpression(e.arguments[0])) {
    const ease = e.arguments[1]
    return { keys: e.arguments[0], ease: ease && ts.isStringLiteral(ease) ? ease.text : ease ? "" : "out-cubic" }
  }
  return null
}

const frameOf = (p: ts.ObjectLiteralElementLike): number | undefined => {
  if (!ts.isPropertyAssignment(p)) return undefined
  const k = p.name
  const n = ts.isNumericLiteral(k) ? Number(k.text) : ts.isStringLiteral(k) || ts.isIdentifier(k) ? Number(k.text) : ts.isComputedPropertyName(k) ? numberOf(k.expression) : NaN
  return n !== undefined && Number.isFinite(n) ? n : undefined
}

function animateOf(el: ts.JsxOpeningElement | ts.JsxSelfClosingElement, s: ts.SourceFile): ts.ObjectLiteralExpression | string {
  const a = el.attributes.properties.filter(ts.isJsxAttribute).find((x) => x.name.getText(s) === "animate")
  if (!a) return "It has no declared motion: nothing here moves it by keys"
  const e = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
  if (!e || !ts.isObjectLiteralExpression(e)) return "Its motion is built in code: change it there"
  return e
}

function axisOf(obj: ts.ObjectLiteralExpression, axis: Axis): ts.PropertyAssignment | undefined {
  return obj.properties.filter(ts.isPropertyAssignment).find((p) => (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === axis)
}

function read(el: ts.JsxOpeningElement | ts.JsxSelfClosingElement, s: ts.SourceFile): Motion {
  const obj = animateOf(el, s)
  if (typeof obj === "string") return { tracks: {}, why: obj }
  const tracks: Motion["tracks"] = {}
  for (const axis of AXES) {
    const p = axisOf(obj, axis)
    const t = p && trackOf(p.initializer)
    if (!t) continue
    const keys: [number, number][] = []
    let literal = true
    for (const k of t.keys.properties) {
      const f = frameOf(k)
      const v = ts.isPropertyAssignment(k) ? numberOf(k.initializer) : undefined
      if (f === undefined || v === undefined) literal = false
      else keys.push([f, v])
    }
    if (literal && keys.length) tracks[axis] = { keys: keys.sort((a, b) => a[0] - b[0]), ease: t.ease }
  }
  return Object.keys(tracks).length ? { tracks } : { tracks, why: "Its motion's keys are computed: change them in the code" }
}

/** The motion of the element at line:col; null when no element is written there. */
export function motionAt(file: string, line: number, col: number): Motion | null {
  const s = src(file, readFileSync(file, "utf8"))
  const el = elementNode(s, line, col)
  return el ? read(el, s) : null
}

const r = (v: number) => String(Math.round(v * 1e4) / 1e4 || 0)

/** The key at `frame` set on each axis named in `to` (an axis with no key at that frame gains one); `remove` takes
 *  the frame's keys out instead (never an axis's last). Returns the motion as it is now. */
export function setKey(file: string, line: number, col: number, frame: number, to: Partial<Record<Axis, number>>, remove = false): Motion {
  const text = readFileSync(file, "utf8")
  const s = src(file, text)
  const el = elementNode(s, line, col)
  if (!el) throw new Error("that part isn't at that place in the file any more")
  const obj = animateOf(el, s)
  if (typeof obj === "string") throw new Error(obj)
  const edits: Edit[] = []
  for (const axis of AXES) {
    if (!remove && to[axis] === undefined) continue
    const p = axisOf(obj, axis)
    const t = p && trackOf(p.initializer)
    if (!t) {
      if (remove) continue
      throw new Error(`its ${axis} isn't moved by keys: change it in the code`)
    }
    const props = t.keys.properties
    const at = props.find((k) => frameOf(k) === frame)
    if (remove) {
      if (!at || props.length <= 1) continue
      // the key and the comma that follows it (or the one before the last)
      const i = props.indexOf(at)
      const from = i === props.length - 1 && i > 0 ? props[i - 1].getEnd() : at.getStart(s)
      const to2 = i < props.length - 1 ? props[i + 1].getStart(s) : at.getEnd()
      edits.push({ from, to: to2, text: "" })
      continue
    }
    if (at && ts.isPropertyAssignment(at)) {
      if (numberOf(at.initializer) === undefined) throw new Error(`its ${axis} at frame ${frame} is computed: change it in the code`)
      edits.push({ from: at.initializer.getStart(s), to: at.initializer.getEnd(), text: r(to[axis]!) })
    } else {
      // in frame order: before the first key past it, else after the last
      const next = props.find((k) => (frameOf(k) ?? -Infinity) > frame)
      if (next) edits.push({ from: next.getStart(s), to: next.getStart(s), text: `${frame}: ${r(to[axis]!)}, ` })
      else {
        const last = props[props.length - 1]
        edits.push(last ? { from: last.getEnd(), to: last.getEnd(), text: `, ${frame}: ${r(to[axis]!)}` } : { from: t.keys.getStart(s) + 1, to: t.keys.getStart(s) + 1, text: ` ${frame}: ${r(to[axis]!)} ` })
      }
    }
  }
  if (edits.length) remember(file, text, applyEdits(text, edits))
  return motionAt(file, line, col)!
}
