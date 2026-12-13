// A script or a document edited where the person reads it in the feed (Shane 11-10: "for something like screenplays
// i'd love to be able to actually edit it"). The file is the document (raea docs/editing.feature): a line changed on
// the page is that line's words changed in its NAME.script.ts, at once, with no save step; Undo puts the file back.
// Only words written out in the file can change here: a line the file works out (a variable, a .map(), a template
// with values) says so, and is changed in the file. A Markdown document is written whole.
//
//   POST /host/script {op: "set", file, at: ["scenes", 0, "beats", 1, "onScreen"], value}  -> {script, undoable}
//   POST /host/script {op: "text", file, value}                                           -> {text, undoable}
//   POST /host/script {op: "undo", file}                                                  -> {script | text, undoable}
//   POST /host/script {op: "read", file}                                                  -> the file as it is now
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { readPost } from "./acp/hub.ts"
import { projectRoot } from "./compositions.ts"

export type Step = string | number

const IDENT = /^[A-Za-z_$][\w$]*$/

/** `(x)`, `x as T`, `x satisfies T`: the expression inside. */
function bare(n: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) n = n.expression
  return n
}

/** The script's object: `export default script({...})`, or `export default {...}`. */
function scriptObject(sf: ts.SourceFile): ts.ObjectLiteralExpression {
  for (const s of sf.statements) {
    if (!ts.isExportAssignment(s) || s.isExportEquals) continue
    let e = bare(s.expression)
    if (ts.isCallExpression(e) && e.arguments[0]) e = bare(e.arguments[0])
    if (ts.isObjectLiteralExpression(e)) return e
  }
  throw new Error("this file's script isn't written as `export default script({...})`, so it can't be changed from the page; change it in the file")
}

const keyOf = (n: ts.PropertyName) => (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n) ? n.text : undefined)
const named = (at: Step[]) => at.map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("").replace(/^\./, "")

/** A new property `key: value` at the end of object `o`, laid out as its other properties are. */
function insert(src: string, sf: ts.SourceFile, o: ts.ObjectLiteralExpression, key: string, value: string): string {
  const prop = `${IDENT.test(key) ? key : JSON.stringify(key)}: ${JSON.stringify(value)}`
  const last = o.properties[o.properties.length - 1]
  if (!last) return `${src.slice(0, o.getStart(sf) + 1)} ${prop} ${src.slice(o.end - 1)}`
  const lineStart = src.lastIndexOf("\n", last.getStart(sf)) + 1
  const indent = /^[ \t]*/.exec(src.slice(lineStart))![0]
  const multi = src.slice(o.getStart(sf), last.getStart(sf)).includes("\n")
  const sep = multi ? `\n${indent}` : " "
  if (o.properties.hasTrailingComma) {
    const comma = src.indexOf(",", last.end) + 1
    return `${src.slice(0, comma)}${sep}${prop},${src.slice(comma)}`
  }
  return `${src.slice(0, last.end)},${sep}${prop}${src.slice(last.end)}`
}

/** `source` with the words at `at` (a path into the script: keys and list places) set to `value`. A key the file
 *  leaves out (an optional one: a scene's heading, a beat's camera) is written in. */
export function setAt(source: string, at: Step[], value: string): string {
  const sf = ts.createSourceFile("x.script.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let node: ts.Expression = scriptObject(sf)
  for (let i = 0; i < at.length; i++) {
    const k = at[i]
    node = bare(node)
    if (typeof k === "number") {
      if (!ts.isArrayLiteralExpression(node)) throw new Error(`${named(at.slice(0, i))} is worked out in the file, not written as a list; change it in the file`)
      const el = node.elements[k]
      if (!el || ts.isSpreadElement(el)) throw new Error(`${named(at.slice(0, i + 1))} isn't written in the file`)
      node = el
      continue
    }
    if (!ts.isObjectLiteralExpression(node)) throw new Error(`${named(at.slice(0, i))} is worked out in the file; change it in the file`)
    const prop = node.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && keyOf(p.name) === k)
    if (!prop) {
      if (i === at.length - 1 && !node.properties.some((p) => ts.isSpreadAssignment(p) || (ts.isShorthandPropertyAssignment(p) && p.name.text === k))) return insert(source, sf, node, k, value)
      throw new Error(`${named(at.slice(0, i + 1))} is worked out in the file; change it in the file`)
    }
    node = prop.initializer
  }
  node = bare(node)
  const words = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined")
  if (!words) throw new Error(`${named(at)} is worked out in the file (${node.getText(sf).slice(0, 40)}), not written as words; change it in the file`)
  return `${source.slice(0, node.getStart(sf))}${JSON.stringify(value)}${source.slice(node.end)}`
}

/** Each file's earlier texts, newest last: what Undo puts back. */
const before = new Map<string, string[]>()

function write(file: string, text: string) {
  const tmp = `${file}.${process.pid}.part`
  writeFileSync(tmp, text)
  renameSync(tmp, file)
}

function check(file: unknown): string {
  const f = String(file ?? "")
  if (!path.isAbsolute(f) || !/\.(script\.ts|md|markdown)$/i.test(f)) throw new Error("which script or document?")
  if (!existsSync(f)) throw new Error(`${path.basename(f)} isn't there any more`)
  const root = projectRoot(path.dirname(f))
  if (!root || !f.startsWith(path.resolve(root) + path.sep)) throw new Error("that file isn't in a raea project")
  return f
}

/** What the page shows after a change: the script as raea reads it, or the document's text. A script raea refuses
 *  after the change is put back, and says why. */
function reread(file: string, was: string, spec?: (f: string) => string) {
  try {
    return { ...readPost(file, spec), undoable: !!before.get(file)?.length }
  } catch (e) {
    write(file, was)
    before.get(file)?.pop()
    throw new Error(String((e as Error).message).replace(/^feed_post: /, ""))
  }
}

export function editScript(b: { op?: unknown; file?: unknown; at?: unknown; value?: unknown }, spec?: (f: string) => string) {
  const file = check(b.file)
  // the file as it is now: the feed item keeps the script as it was posted, and an agent or an editor may have
  // changed the file since
  if (b.op === "read") return { ...readPost(file, spec), undoable: !!before.get(file)?.length }
  const was = readFileSync(file, "utf8")
  if (b.op === "undo") {
    const prev = before.get(file)?.pop()
    if (prev === undefined) throw new Error("nothing to undo here")
    write(file, prev)
    return { ...readPost(file, spec), undoable: !!before.get(file)?.length }
  }
  let next: string
  if (b.op === "text") {
    if (!/\.(md|markdown)$/i.test(file)) throw new Error("a script is changed a line at a time")
    next = String(b.value ?? "")
    if (!next.trim()) throw new Error("a document can't be emptied from the page")
  } else if (b.op === "set") {
    if (!file.endsWith(".script.ts")) throw new Error("a document is changed whole")
    const at = Array.isArray(b.at) ? (b.at as unknown[]) : []
    if (!at.length || !at.every((k) => typeof k === "string" || (typeof k === "number" && Number.isInteger(k) && k >= 0))) throw new Error("which line?")
    next = setAt(was, at as Step[], String(b.value ?? ""))
  } else throw new Error(`op is read, set, text or undo, not ${String(b.op)}`)
  if (next === was) return { ...readPost(file, spec), undoable: !!before.get(file)?.length }
  const stack = before.get(file) ?? []
  stack.push(was)
  if (stack.length > 50) stack.shift()
  before.set(file, stack)
  write(file, next)
  return reread(file, was, spec)
}
