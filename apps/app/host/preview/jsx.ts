// A picked thing's own JSX (raea docs/preview.feature PV4d): the element written at file:line:col (a pick's key, the
// source stamp engine/bundle gives every element and 3D part), its attributes as they are written, and one of them set
// to a new value in the file. A literal is a control (a number, a string, a colour, a switch, a short list of
// numbers); anything computed is shown as its code and left alone. Each write keeps the file as it was, for Undo.
import { readFileSync, writeFileSync } from "node:fs"
import ts from "typescript"

export type Value = number | string | boolean | number[]

export interface Attr {
  name: string
  kind: "number" | "string" | "color" | "boolean" | "vector" | "expression"
  /** a literal's value */
  value?: Value
  /** as written, for an expression */
  text: string
}

export interface Element {
  tag: string
  line: number
  col: number
  attrs: Attr[]
}

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement

const parse = (file: string, text: string) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

/** The element whose `<` is at line:col (both from 1, as the stamp counts). */
export const elementNode = (src: ts.SourceFile, line: number, col: number) => at(src, line, col)

function at(src: ts.SourceFile, line: number, col: number): Opening | null {
  let hit: Opening | null = null
  const walk = (n: ts.Node) => {
    if (hit) return
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const p = src.getLineAndCharacterOfPosition(n.getStart(src))
      if (p.line + 1 === line && p.character + 1 === col) return void (hit = n)
    }
    ts.forEachChild(n, walk)
  }
  walk(src)
  return hit
}

const num = (e: ts.Expression): number | undefined =>
  ts.isNumericLiteral(e) ? Number(e.text) : ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand) ? -Number(e.operand.text) : undefined

function read(a: ts.JsxAttribute, src: ts.SourceFile): Attr {
  const name = a.name.getText(src)
  const init = a.initializer
  if (!init) return { name, kind: "boolean", value: true, text: "" }
  if (ts.isStringLiteral(init)) return { name, kind: /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(init.text) ? "color" : "string", value: init.text, text: init.getText(src) }
  const e = ts.isJsxExpression(init) ? init.expression : undefined
  const text = e ? e.getText(src) : init.getText(src)
  if (!e) return { name, kind: "expression", text }
  const n = num(e)
  if (n !== undefined) return { name, kind: "number", value: n, text }
  if (e.kind === ts.SyntaxKind.TrueKeyword || e.kind === ts.SyntaxKind.FalseKeyword) return { name, kind: "boolean", value: e.kind === ts.SyntaxKind.TrueKeyword, text }
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return { name, kind: "string", value: e.text, text }
  if (ts.isArrayLiteralExpression(e) && e.elements.length > 0 && e.elements.length <= 4) {
    const v = e.elements.map((x) => num(x))
    if (v.every((x) => x !== undefined)) return { name, kind: "vector", value: v as number[], text }
  }
  return { name, kind: "expression", text }
}

/** The element at line:col of `file` (an absolute path), or null when nothing is written there any more. */
export function elementAt(file: string, line: number, col: number): Element | null {
  const src = parse(file, readFileSync(file, "utf8"))
  const el = at(src, line, col)
  if (!el) return null
  return { tag: el.tagName.getText(src), line, col, attrs: el.attributes.properties.filter(ts.isJsxAttribute).map((a) => read(a, src)) }
}

const round = (n: number) => String(Math.round(n * 1e6) / 1e6)
/** A value as JSX writes it. */
export const written = (v: Value): string => (typeof v === "number" ? `{${round(v)}}` : typeof v === "boolean" ? `{${v}}` : Array.isArray(v) ? `{[${v.map(round).join(", ")}]}` : JSON.stringify(v))

const before = new Map<string, string[]>()

/** `name` set to `value` on the element at line:col of `file`: its literal replaced, or the attribute added. A
 *  computed attribute is refused. Returns the element as it is now. */
export function setAt(file: string, line: number, col: number, name: string, value: Value): Element {
  const text = readFileSync(file, "utf8")
  const src = parse(file, text)
  const el = at(src, line, col)
  if (!el) throw new Error("that element isn't at that place in the file any more")
  if (!/^[A-Za-z_][\w-]*$/.test(name)) throw new Error(`${name} isn't a prop's name`)
  const a = el.attributes.properties.filter(ts.isJsxAttribute).find((x) => x.name.getText(src) === name)
  let next: string
  if (a) {
    if (read(a, src).kind === "expression") throw new Error(`${name} is computed there (${read(a, src).text.slice(0, 60)}): change it in the code`)
    next = text.slice(0, a.getStart(src)) + `${name}=${written(value)}` + text.slice(a.getEnd())
  } else {
    // after the last attribute, else after the tag's name
    const after = el.attributes.properties.length ? el.attributes.properties[el.attributes.properties.length - 1].getEnd() : el.tagName.getEnd()
    next = `${text.slice(0, after)} ${name}=${written(value)}${text.slice(after)}`
  }
  before.set(file, [...(before.get(file) ?? []).slice(-49), text])
  writeFileSync(file, next)
  return elementAt(file, line, col)!
}

/** `file` written as `next`, its text before (`was`) kept for Undo: how the scene inspector's writes (host/scene)
 *  share this history, so a card's Undo and a gizmo's are one. */
export function remember(file: string, was: string, next: string): void {
  before.set(file, [...(before.get(file) ?? []).slice(-49), was])
  writeFileSync(file, next)
}

/** The file as it was before the last write here; false when there is none. */
export function undo(file: string): boolean {
  const stack = before.get(file)
  const last = stack?.pop()
  if (last === undefined) return false
  writeFileSync(file, last)
  return true
}

export const undoable = (file: string) => (before.get(file)?.length ?? 0) > 0
