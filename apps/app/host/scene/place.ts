// Where a 3D part stands, as its JSX writes it (raea docs/scene-feed.feature SF4): read from the element at
// file:line:col and written back in the form it is already in. Two forms are written by hand in raea scenes:
//
//   transform={Transform.fromXyz(1, 0, 2).withRotation(Quat.fromEuler("XYZ", 0, 1.57, 0)).withScale(2)}   (Mesh3d, a
//                                                       camera, a light: Bevy's Transform, raea/transform)
//   position={[1, 0, 2]} rotation={[0, 1.57, 0]} scale={2}                                               (Mesh, Model, Group)
//
// Each of the three channels (position, rotation as XYZ Euler radians, scale) is its numbers when they are written as
// numbers, absent when nothing sets it, or computed (its code, shown and left alone: a part placed by a frame's
// arithmetic, a spring, a prop is procedural and moved through its props, not by hand). Each write keeps the file as
// it was, for Undo (jsx.ts's own stack, so a card's Undo and a gizmo's are one history).
import { readFileSync } from "node:fs"
import ts from "typescript"
import { elementNode, remember } from "../preview/jsx.ts"

export type Vec3 = [number, number, number]

export interface Channel {
  /** its numbers, when it is written as numbers */
  value?: Vec3
  /** as written, when it is computed */
  code?: string
}

export interface Placement {
  tag: string
  /** how it is written: Bevy's Transform, position/rotation/scale props, or not at all yet */
  form: "transform" | "props" | "none"
  position: Channel
  /** XYZ Euler angles, radians */
  rotation: Channel
  scale: Channel
}

const src = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

/** A number written as one: a literal, a sign, Math.PI, and + - * / of those ("Math.PI / 2", "-0.5"). */
export function numberOf(e: ts.Expression): number | undefined {
  if (ts.isParenthesizedExpression(e)) return numberOf(e.expression)
  if (ts.isNumericLiteral(e)) return Number(e.text)
  if (ts.isPrefixUnaryExpression(e) && (e.operator === ts.SyntaxKind.MinusToken || e.operator === ts.SyntaxKind.PlusToken)) {
    const n = numberOf(e.operand)
    return n === undefined ? undefined : e.operator === ts.SyntaxKind.MinusToken ? -n : n
  }
  if (ts.isPropertyAccessExpression(e) && e.expression.getText() === "Math" && e.name.text === "PI") return Math.PI
  if (ts.isBinaryExpression(e)) {
    const [a, b] = [numberOf(e.left), numberOf(e.right)]
    if (a === undefined || b === undefined) return undefined
    switch (e.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
        return a + b
      case ts.SyntaxKind.MinusToken:
        return a - b
      case ts.SyntaxKind.AsteriskToken:
        return a * b
      case ts.SyntaxKind.SlashToken:
        return b === 0 ? undefined : a / b
    }
  }
  return undefined
}

const vecOf = (e: ts.Expression | undefined): Vec3 | undefined => {
  if (!e || !ts.isArrayLiteralExpression(e) || e.elements.length !== 3) return undefined
  const v = e.elements.map(numberOf)
  return v.every((n) => n !== undefined) ? (v as Vec3) : undefined
}

const scaleOf = (e: ts.Expression | undefined): Vec3 | undefined => {
  if (!e) return undefined
  const n = numberOf(e)
  return n !== undefined ? [n, n, n] : vecOf(e)
}

// ---- quaternions and XYZ Euler angles, as raea's SDK composes them (Quat.fromEuler("XYZ"): X, then Y, then Z)

type Quat = [number, number, number, number]
const qmul = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const axis = (i: 0 | 1 | 2, a: number): Quat => {
  const q: Quat = [0, 0, 0, Math.cos(a / 2)]
  q[i] = Math.sin(a / 2)
  return q
}
export const quatOf = ([x, y, z]: Vec3): Quat => qmul(qmul(axis(0, x), axis(1, y)), axis(2, z))
/** The XYZ Euler angles of a quaternion (the inverse of quatOf, away from the poles). */
export function eulerOf([x, y, z, w]: Quat): Vec3 {
  // the rotation's matrix, then R = Rx Ry Rz read back
  const m02 = 2 * (x * z + w * y)
  const m12 = 2 * (y * z - w * x)
  const m22 = 1 - 2 * (x * x + y * y)
  const m01 = 2 * (x * y - w * z)
  const m00 = 1 - 2 * (y * y + z * z)
  const ey = Math.asin(Math.max(-1, Math.min(1, m02)))
  if (Math.abs(m02) < 0.999999) return [Math.atan2(-m12, m22), ey, Math.atan2(-m01, m00)]
  const m10 = 2 * (x * y + w * z)
  const m11 = 1 - 2 * (x * x + z * z)
  return [Math.atan2(m10, m11), ey, 0]
}

/** A rotation written as numbers: Quat.fromEuler("XYZ", a, b, c), Quat.fromRotationX/Y/Z(a), Quat.IDENTITY, or a
 *  quaternion's four numbers. */
function rotationOf(e: ts.Expression | undefined): Vec3 | undefined {
  if (!e) return undefined
  if (ts.isArrayLiteralExpression(e) && e.elements.length === 4) {
    const q = e.elements.map(numberOf)
    return q.every((n) => n !== undefined) ? eulerOf(q as Quat) : undefined
  }
  if (e.getText().replace(/\s/g, "") === "Quat.IDENTITY") return [0, 0, 0]
  if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression) || e.expression.expression.getText() !== "Quat") return undefined
  const name = e.expression.name.text
  const args = e.arguments
  if (name === "fromEuler" && args.length === 4 && ts.isStringLiteral(args[0]) && args[0].text === "XYZ") {
    const v = [numberOf(args[1]), numberOf(args[2]), numberOf(args[3])]
    return v.every((n) => n !== undefined) ? (v as Vec3) : undefined
  }
  const one = /^fromRotation([XYZ])$/.exec(name)
  if (one && args.length === 1) {
    const a = numberOf(args[0])
    if (a === undefined) return undefined
    const v: Vec3 = [0, 0, 0]
    v["XYZ".indexOf(one[1])] = a
    return v
  }
  return undefined
}

// ---- Bevy's Transform, built as a chain: Transform.fromXyz(...).withRotation(...).withScale(...)

interface Link {
  name: string
  /** the call, or the base's property access (Transform.IDENTITY) */
  node: ts.Expression
  args: ts.NodeArray<ts.Expression> | undefined
}

/** The chain's links, base first; null when the expression isn't a chain on Transform. */
function chainOf(e: ts.Expression): Link[] | null {
  const links: Link[] = []
  let at: ts.Expression = e
  for (;;) {
    if (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) {
      links.unshift({ name: at.expression.name.text, node: at, args: at.arguments })
      if (at.expression.expression.getText() === "Transform") return links
      at = at.expression.expression
    } else if (ts.isPropertyAccessExpression(at) && at.expression.getText() === "Transform") {
      links.unshift({ name: at.name.text, node: at, args: undefined })
      return links
    } else return null
  }
}

const code = (n: ts.Node, s: ts.SourceFile) => n.getText(s)

function readTransform(e: ts.Expression, s: ts.SourceFile): Pick<Placement, "position" | "rotation" | "scale"> {
  const chain = chainOf(e)
  // a transform that is not a chain of Transform's builders (a variable, a call of the scene's own) is all computed
  if (!chain) return { position: { code: code(e, s) }, rotation: { code: code(e, s) }, scale: { code: code(e, s) } }
  const out: Pick<Placement, "position" | "rotation" | "scale"> = { position: {}, rotation: {}, scale: {} }
  const set = (ch: Channel, v: Vec3 | undefined, n: ts.Node) => (v ? ((ch.value = v), delete ch.code) : ((ch.code = code(n, s)), delete ch.value))
  for (const l of chain) {
    const a = l.args
    switch (l.name) {
      case "IDENTITY":
        break
      case "fromXyz": {
        const v = a?.length === 3 ? a.map(numberOf) : []
        set(out.position, v.length === 3 && v.every((n) => n !== undefined) ? (v as Vec3) : undefined, l.node)
        break
      }
      case "fromTranslation":
      case "withTranslation":
        set(out.position, vecOf(a?.[0]), l.node)
        break
      case "fromRotation":
      case "withRotation":
        set(out.rotation, rotationOf(a?.[0]), l.node)
        break
      case "fromScale":
      case "withScale":
        set(out.scale, scaleOf(a?.[0]), l.node)
        break
      // a rotation worked out from where it stands and what it faces: a camera's, a light's
      case "lookingAt":
        out.rotation = { code: `.lookingAt(${a?.map((x) => code(x, s)).join(", ") ?? ""})` }
        break
      default:
        // a builder this doesn't know: nothing here is safe to rewrite
        return { position: { code: code(e, s) }, rotation: { code: code(e, s) }, scale: { code: code(e, s) } }
    }
  }
  return out
}

const attr = (el: ts.JsxOpeningElement | ts.JsxSelfClosingElement, name: string, s: ts.SourceFile) => el.attributes.properties.filter(ts.isJsxAttribute).find((a) => a.name.getText(s) === name)
const exprOf = (a: ts.JsxAttribute | undefined) => (a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined)

/** Tags placed by position/rotation/scale props when they have no placement yet; anything else takes Bevy's transform. */
const PROPS_TAGS = new Set(["Mesh", "Model", "Group", "Splat", "Box", "Place", "Text3D"])

function read(el: ts.JsxOpeningElement | ts.JsxSelfClosingElement, s: ts.SourceFile): Placement {
  const tag = el.tagName.getText(s)
  const t = attr(el, "transform", s)
  if (t) {
    const e = exprOf(t)
    const whole = { code: t.initializer?.getText(s) ?? "" }
    return { tag, form: "transform", ...(e ? readTransform(e, s) : { position: whole, rotation: whole, scale: whole }) }
  }
  const [p, r, q, sc] = ["position", "rotation", "quaternion", "scale"].map((n) => attr(el, n, s))
  if (!p && !r && !q && !sc) return { tag, form: "none", position: {}, rotation: {}, scale: {} }
  const ch = (a: ts.JsxAttribute | undefined, v: Vec3 | undefined): Channel => (!a ? {} : v ? { value: v } : { code: exprOf(a)?.getText(s) ?? a.getText(s) })
  return { tag, form: "props", position: ch(p, vecOf(exprOf(p))), rotation: q ? ch(q, rotationOf(exprOf(q))) : ch(r, vecOf(exprOf(r))), scale: ch(sc, scaleOf(exprOf(sc))) }
}

/** The placement of the element at line:col of `file`; null when no element is written there. */
export function placementAt(file: string, line: number, col: number): Placement | null {
  const text = readFileSync(file, "utf8")
  const s = src(file, text)
  const el = elementNode(s, line, col)
  return el ? read(el, s) : null
}

const r6 = (n: number) => String(Math.round(n * 1e4) / 1e4 || 0)
const vec = (v: Vec3) => `[${v.map(r6).join(", ")}]`
const scaleText = (v: Vec3) => (v[0] === v[1] && v[1] === v[2] ? r6(v[0]) : vec(v))
const eulerText = (v: Vec3) => `Quat.fromEuler("XYZ", ${v.map(r6).join(", ")})`

export interface Move {
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3
}

/** The Transform chain's text with the channels in `to` set; a computed channel named in `to` is refused. */
function writeTransform(e: ts.Expression, s: ts.SourceFile, to: Move, now: Pick<Placement, "position" | "rotation" | "scale">): string {
  const chain = chainOf(e)
  if (!chain) throw new Error("its transform is computed: change it in the code")
  for (const k of ["position", "rotation", "scale"] as const) if (to[k] && now[k].code) throw new Error(`its ${k} is computed (${now[k].code!.slice(0, 60)}): change it in the code`)
  // each link's text, replaced where it sets a channel being written; what nothing sets yet is appended
  let done = { position: false, rotation: false, scale: false }
  const parts = chain.map((l) => {
    switch (l.name) {
      case "fromXyz":
        if (to.position) return (done.position = true), `fromXyz(${to.position.map(r6).join(", ")})`
        break
      case "fromTranslation":
      case "withTranslation":
        if (to.position) return (done.position = true), `${l.name}(${vec(to.position)})`
        break
      case "fromRotation":
      case "withRotation":
        if (to.rotation) return (done.rotation = true), `${l.name}(${eulerText(to.rotation)})`
        break
      case "fromScale":
        if (to.scale) return (done.scale = true), `fromScale(${vec(to.scale)})`
        break
      case "withScale":
        if (to.scale) return (done.scale = true), `withScale(${scaleText(to.scale)})`
        break
    }
    return l.args ? `${l.name}(${l.args.map((a) => a.getText(s)).join(", ")})` : l.name
  })
  if (to.position && !done.position) parts.push(`withTranslation(${vec(to.position)})`)
  if (to.rotation && !done.rotation) parts.push(`withRotation(${eulerText(to.rotation)})`)
  if (to.scale && !done.scale) parts.push(`withScale(${scaleText(to.scale)})`)
  // a lookingAt faces from where the part stands: it stays last, after the translation it reads
  const look = parts.findIndex((p) => p.startsWith("lookingAt("))
  if (look >= 0 && look < parts.length - 1) parts.push(...parts.splice(look, 1))
  return `Transform.${parts.join(".")}`
}

interface Edit {
  from: number
  to: number
  text: string
}

const apply = (text: string, edits: Edit[]) => [...edits].sort((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), text)

/** `names` imported from `module`, added to an import that is already there or as a new line after the last import. */
export function importEdits(s: ts.SourceFile, wants: { name: string; from: string }[]): Edit[] {
  const imports = s.statements.filter(ts.isImportDeclaration)
  const have = new Set<string>()
  for (const i of imports) {
    const b = i.importClause?.namedBindings
    if (b && ts.isNamedImports(b)) for (const e of b.elements) have.add(e.name.text)
    if (i.importClause?.name) have.add(i.importClause.name.text)
  }
  const edits: Edit[] = []
  const byModule = new Map<string, string[]>()
  for (const w of wants) if (!have.has(w.name)) byModule.set(w.from, [...(byModule.get(w.from) ?? []), w.name])
  for (const [from, names] of byModule) {
    const there = imports.find((i) => ts.isStringLiteral(i.moduleSpecifier) && i.moduleSpecifier.text === from && i.importClause?.namedBindings && ts.isNamedImports(i.importClause.namedBindings) && !i.importClause.isTypeOnly)
    if (there) {
      const b = there.importClause!.namedBindings as ts.NamedImports
      const last = b.elements[b.elements.length - 1]
      edits.push(last ? { from: last.getEnd(), to: last.getEnd(), text: `, ${names.join(", ")}` } : { from: b.getStart(s) + 1, to: b.getStart(s) + 1, text: ` ${names.join(", ")} ` })
    } else {
      const after = imports.length ? imports[imports.length - 1].getEnd() : 0
      edits.push({ from: after, to: after, text: `${after ? "\n" : ""}import { ${names.join(", ")} } from "${from}";${after ? "" : "\n"}` })
    }
  }
  return edits
}

/** How many lines the edits add above `pos`: an element's stamp (its line) moves down by that many. */
export const linesAbove = (edits: Edit[], pos: number) => edits.filter((e) => e.from <= pos).reduce((n, e) => n + (e.text.match(/\n/g)?.length ?? 0), 0)

/** The element at line:col placed at `to`: only the channels named change, each written in the form the element is
 *  already in. Returns its placement as it is now, and how many lines the write added above it (an import): its
 *  stamp is that many lines further down. */
export function placeAt(file: string, line: number, col: number, to: Move): Placement & { shift: number } {
  const text = readFileSync(file, "utf8")
  const s = src(file, text)
  const el = elementNode(s, line, col)
  if (!el) throw new Error("that part isn't at that place in the file any more")
  const now = read(el, s)
  const edits: Edit[] = []
  const add = (t: string) => {
    const props = el.attributes.properties
    const after = props.length ? props[props.length - 1].getEnd() : el.tagName.getEnd()
    edits.push({ from: after, to: after, text: ` ${t}` })
  }
  const form = now.form === "none" ? (PROPS_TAGS.has(now.tag) ? "props" : "transform") : now.form
  if (form === "transform") {
    const t = attr(el, "transform", s)
    const e = exprOf(t)
    if (t && !e) throw new Error("its transform is computed: change it in the code")
    if (t && e) edits.push({ from: e.getStart(s), to: e.getEnd(), text: writeTransform(e, s, to, now) })
    else {
      const parts = [to.position ? `fromXyz(${to.position.map(r6).join(", ")})` : "IDENTITY", ...(to.rotation ? [`withRotation(${eulerText(to.rotation)})`] : []), ...(to.scale ? [`withScale(${scaleText(to.scale)})`] : [])]
      add(`transform={Transform.${parts.join(".")}}`)
    }
    edits.push(...importEdits(s, [{ name: "Transform", from: "raea/transform" }, ...(to.rotation ? [{ name: "Quat", from: "raea/transform" }] : [])]))
  } else {
    const put = (name: string, value: string, ch: Channel) => {
      const a = attr(el, name, s)
      if (a && ch.code) throw new Error(`its ${name} is computed (${ch.code.slice(0, 60)}): change it in the code`)
      if (a) edits.push({ from: a.getStart(s), to: a.getEnd(), text: `${name}={${value}}` })
      else add(`${name}={${value}}`)
    }
    if (to.position) put("position", vec(to.position), now.position)
    if (to.rotation) {
      // a part turned by a quaternion keeps one
      if (attr(el, "quaternion", s)) put("quaternion", `[${quatOf(to.rotation).map(r6).join(", ")}]`, now.rotation)
      else put("rotation", vec(to.rotation), now.rotation)
    }
    if (to.scale) put("scale", scaleText(to.scale), now.scale)
  }
  if (!edits.length) return { ...now, shift: 0 }
  const shift = linesAbove(edits, el.getStart(s))
  remember(file, text, apply(text, edits))
  return { ...placementAt(file, line + shift, col)!, shift }
}

export { apply as applyEdits, type Edit }
