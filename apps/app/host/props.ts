// A component's props, for its page on the Compositions view (docs/organize.md, 11-07): what each prop is (read from
// the component's TypeScript with the compiler, like parts.ts), its default (the destructuring's `= value`), and where
// the project's compositions use it with what values. Plus the two writes: a new default (into the component's own
// file: every composition using it changes) and one use's value (into that composition's next version, NAME-vN.tsx,
// never over the last). And the preview: the component alone, rendered as a still by a throwaway one-frame
// composition written beside it, cached by the file, the props and the frame.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { RENDERS } from "./paths.ts"
import { numberFor, standIns } from "./preview/standin.ts"

export type Literal = string | number | boolean | Fields
/** An object prop set on the page field by field (a camera's `view: { d, lens }`): written as an object literal. */
export type Fields = { [field: string]: string | number | boolean }
export type PropKind = "number" | "boolean" | "choice" | "color" | "string" | "fields" | "other"

export interface PropDef {
  name: string
  kind: PropKind
  optional: boolean
  /** the `= value` the component destructures it with */
  default?: Literal
  /** a choice's options */
  options?: string[]
  /** the type as written, for "other" */
  type: string
  /** an object of plain values ("fields"): each field as a prop, its default the object's own or a stand-in's, so a
   *  change to one field writes the whole object */
  fields?: PropDef[]
  /** a named object type the page can't set (a camera Rig of points), its members written out, for a stand-in */
  shape?: string
  /** its comment in the source */
  doc?: string
}

export interface Use {
  /** the composition's file, relative to the project */
  file: string
  line: number
  /** the literal values it passes (others are left out) */
  props: Record<string, Literal>
  /** the props it passes as expressions the page can't show */
  computed: string[]
}

export interface ComponentProps {
  /** the component's exported name ("default" for a default export) */
  export: string
  props: PropDef[]
  uses: Use[]
  /** whether the props are destructured, so a default can be written */
  destructured: boolean
}

const COLOR = /colou?r|fill|stroke|background|bg$|tint|accent|ink/i
const looksColor = (v: unknown) => typeof v === "string" && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\(|oklab\()/i.test(v.trim())

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

function literalOf(e: ts.Expression | undefined): Literal | undefined {
  if (!e) return undefined
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text
  if (ts.isNumericLiteral(e)) return Number(e.text)
  if (e.kind === ts.SyntaxKind.TrueKeyword) return true
  if (e.kind === ts.SyntaxKind.FalseKeyword) return false
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) return -Number(e.operand.text)
  if (ts.isParenthesizedExpression(e)) return literalOf(e.expression)
  if (ts.isObjectLiteralExpression(e)) {
    // `{ d: 4, lens: 35 }`: plain values only, or the page can't show it
    const out: Fields = {}
    for (const p of e.properties) {
      if (!ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name)) return undefined
      const v = literalOf(p.initializer)
      if (v === undefined || typeof v === "object") return undefined
      out[p.name.getText().replace(/^["']|["']$/g, "")] = v
    }
    return out
  }
  return undefined
}

const docOf = (node: ts.Node, src: ts.SourceFile) => {
  const text = src.getFullText()
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []
  const said = ranges
    .map((r) => text.slice(r.pos, r.end).replace(/^\/\*\*?|\*\/$/g, "").replace(/^\s*\/\/\s?/gm, "").replace(/^\s*\*\s?/gm, "").trim())
    .join(" ")
    .trim()
  return said || undefined
}

interface Found {
  name: string
  param?: ts.ParameterDeclaration
}

/** The exported function components in a file: `export function Name(…)`, `export default function …`, `export const
 *  Name = (…) =>`. */
function componentsIn(src: ts.SourceFile): Found[] {
  const out: Found[] = []
  const exported = (n: ts.Node) => ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  const isDefault = (n: ts.Node) => ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
  for (const s of src.statements) {
    if (ts.isFunctionDeclaration(s) && exported(s)) {
      const name = isDefault(s) ? "default" : (s.name?.text ?? "default")
      if (name === "default" || /^[A-Z]/.test(name)) out.push({ name, param: s.parameters[0] })
    }
    if (ts.isVariableStatement(s) && exported(s))
      for (const d of s.declarationList.declarations) {
        const init = d.initializer
        if (ts.isIdentifier(d.name) && /^[A-Z]/.test(d.name.text) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) out.push({ name: d.name.text, param: init.parameters[0] })
      }
  }
  return out
}

type Decl = ts.InterfaceDeclaration | ts.TypeAliasDeclaration
const declIn = (src: ts.SourceFile, name: string) => src.statements.find((s): s is Decl => (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s.name.text === name)

/** A type `src` names: its declaration there, or in the project file a relative import brings it from (a camera's Rig
 *  from ../set/look). */
function declOf(name: string, src: ts.SourceFile): Decl | undefined {
  const here = declIn(src, name)
  if (here) return here
  for (const s of src.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.moduleSpecifier.text.startsWith(".")) continue
    const named = s.importClause?.namedBindings
    const el = named && ts.isNamedImports(named) ? named.elements.find((e) => e.name.text === name) : undefined
    if (!el) continue
    const base = path.resolve(path.dirname(src.fileName), s.moduleSpecifier.text.replace(/\.(tsx?|jsx?)$/, ""))
    const file = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")].find((f) => existsSync(f))
    try {
      return file ? declIn(parse(file), (el.propertyName ?? el.name).text) : undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

/** The members of a props type: a type literal, or an interface or type alias it names (declOf). Each member's text is
 *  read from its own file (m.getSourceFile()). */
function membersOf(type: ts.TypeNode | undefined, src: ts.SourceFile): ts.TypeElement[] {
  if (!type) return []
  if (ts.isTypeLiteralNode(type)) return [...type.members]
  if (ts.isIntersectionTypeNode(type)) return type.types.flatMap((t) => membersOf(t, src))
  if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && !type.typeArguments) {
    const d = declOf(type.typeName.text, src)
    if (d && ts.isInterfaceDeclaration(d)) return [...d.members]
    if (d) return membersOf(d.type, d.getSourceFile())
  }
  return []
}

/** A field's value when the object has none for it: what a stand-in gives (preview/standin.ts). */
const seedOf = (f: PropDef): string | number | boolean => (f.kind === "number" ? Number(numberFor(f.name)) : f.kind === "boolean" ? false : f.kind === "choice" ? f.options![0] : "")

/** An object type of plain values (`{ d: number; lens: number }`, or a local interface or alias of one) as fields. */
function fieldsOf(members: ts.TypeElement[], def: Literal | undefined): PropDef[] | undefined {
  if (!members.length || !members.every((m) => ts.isPropertySignature(m) && !!m.type)) return undefined
  const own = def && typeof def === "object" ? def : {}
  const out: PropDef[] = []
  for (const m of members as ts.PropertySignature[]) {
    const at = m.getSourceFile()
    const name = m.name.getText(at).replace(/^["']|["']$/g, "")
    const k = kindOf(name, m.type, own[name], at)
    if (k.kind === "fields" || k.kind === "other") return undefined
    const f: PropDef = { name, optional: !!m.questionToken, ...k, doc: docOf(m, at) }
    out.push({ ...f, default: own[name] ?? seedOf(f) })
  }
  return out
}

function kindOf(name: string, t: ts.TypeNode | undefined, def: Literal | undefined, src: ts.SourceFile): Pick<PropDef, "kind" | "options" | "type" | "fields" | "shape"> {
  const type = t ? t.getText(src) : typeof def === "undefined" ? "unknown" : typeof def
  const k = t?.kind
  if (k === ts.SyntaxKind.NumberKeyword || (!t && typeof def === "number")) return { kind: "number", type }
  if (k === ts.SyntaxKind.BooleanKeyword || (!t && typeof def === "boolean")) return { kind: "boolean", type }
  if (t && (ts.isUnionTypeNode(t) || ts.isLiteralTypeNode(t))) {
    const parts: readonly ts.TypeNode[] = ts.isUnionTypeNode(t) ? t.types : [t]
    const strings = parts.filter((p): p is ts.LiteralTypeNode => ts.isLiteralTypeNode(p) && ts.isStringLiteral(p.literal)).map((p) => (p.literal as ts.StringLiteral).text)
    const rest = parts.filter((p) => !(ts.isLiteralTypeNode(p) && ts.isStringLiteral(p.literal)) && p.kind !== ts.SyntaxKind.UndefinedKeyword)
    if (strings.length && !rest.length) return { kind: "choice", options: strings, type }
  }
  if (k === ts.SyntaxKind.StringKeyword || (!t && typeof def === "string")) return { kind: COLOR.test(name) || looksColor(def) ? "color" : "string", type }
  // an object type: written here, or named (declared here or imported from the project)
  const named = !!t && ts.isTypeReferenceNode(t) && !t.typeArguments
  const members = t && (ts.isTypeLiteralNode(t) || named) ? membersOf(t, src) : []
  const fields = fieldsOf(members, def)
  if (fields) return { kind: "fields", type, fields }
  if (named && members.length) return { kind: "other", type, shape: `{ ${members.map((m) => m.getText(m.getSourceFile()).replace(/[;,]\s*$/, "")).join("; ")} }` }
  return { kind: "other", type }
}

/** The component's import name in a composition: the default import, or the named import of `exp`. */
function localName(src: ts.SourceFile, fromFile: string, componentAbs: string, exp: string): string | undefined {
  for (const s of src.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.importClause) continue
    const spec = s.moduleSpecifier.text
    if (!spec.startsWith(".")) continue
    const to = path.resolve(path.dirname(fromFile), spec).replace(/\.(tsx|ts)$/, "")
    if (to !== componentAbs.replace(/\.tsx$/, "")) continue
    const c = s.importClause
    if (exp === "default" && c.name) return c.name.text
    if (c.namedBindings && ts.isNamedImports(c.namedBindings))
      for (const el of c.namedBindings.elements) if ((el.propertyName ?? el.name).text === exp) return el.name.text
  }
  return undefined
}

interface JsxUse {
  node: ts.JsxSelfClosingElement | ts.JsxOpeningElement
  line: number
}

function jsxUses(src: ts.SourceFile, tag: string): JsxUse[] {
  const out: JsxUse[] = []
  const walk = (n: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText(src) === tag) out.push({ node: n, line: src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1 })
    ts.forEachChild(n, walk)
  }
  walk(src)
  return out
}

function attrsOf(u: JsxUse): Pick<Use, "props" | "computed"> {
  const props: Record<string, Literal> = {}
  const computed: string[] = []
  for (const a of u.node.attributes.properties) {
    if (!ts.isJsxAttribute(a)) continue
    const name = a.name.getText()
    const init = a.initializer
    if (!init) props[name] = true
    else if (ts.isStringLiteral(init)) props[name] = init.text
    else if (ts.isJsxExpression(init)) {
      const v = literalOf(init.expression)
      if (v === undefined) computed.push(name)
      else props[name] = v
    }
  }
  return { props, computed }
}

/** What the page needs for one component: its props and where the compositions use it. `compositions` are the
 *  project's composition files (relative), `file` the component's (relative), `exp` which export (first when unset). */
export function componentProps(dir: string, file: string, compositions: string[], exp?: string): ComponentProps {
  const abs = path.join(dir, file)
  const src = parse(abs)
  const found = componentsIn(src)
  // with none asked for: the default export, else the one named after the file (part.tsx's Part, not the InWorld
  // provider written above it), else the first
  const named = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "")
  const c = found.find((f) => f.name === exp) ?? found.find((f) => f.name === "default") ?? found.find((f) => named(f.name) === named(path.basename(file, ".tsx"))) ?? found[0]
  if (!c) throw new Error(`${file} exports no function component`)
  const binding = c.param && ts.isObjectBindingPattern(c.param.name) ? c.param.name : undefined
  const defaults = new Map<string, Literal | undefined>()
  for (const el of binding?.elements ?? []) {
    const key = el.propertyName?.getText(src) ?? el.name.getText(src)
    defaults.set(key, literalOf(el.initializer))
  }
  const members = membersOf(c.param?.type, src)
  const props: PropDef[] = members
    .filter((m): m is ts.PropertySignature => ts.isPropertySignature(m) && !!m.name)
    .map((m) => {
      const at = m.getSourceFile()
      const name = m.name.getText(at).replace(/^["']|["']$/g, "")
      const def = defaults.get(name)
      return { name, optional: !!m.questionToken, ...(def !== undefined ? { default: def } : {}), ...kindOf(name, m.type, def, at), doc: docOf(m, at) }
    })
  // destructured names with no type: still props, known by their default. Typed by something the page can't read
  // (ComponentProps<typeof ShaderMesh>), whether one is required is unknown, so none is called required
  const unread = !!c.param?.type && !members.length
  for (const [name, def] of defaults) if (!props.some((p) => p.name === name)) props.push({ name, optional: unread || def !== undefined, ...(def !== undefined ? { default: def } : {}), ...kindOf(name, undefined, def, src) })
  const uses: Use[] = []
  for (const f of compositions) {
    const fa = path.join(dir, f)
    let s: ts.SourceFile
    try {
      s = parse(fa)
    } catch {
      continue
    }
    const tag = localName(s, fa, abs, c.name)
    if (!tag) continue
    for (const u of jsxUses(s, tag)) uses.push({ file: f, line: u.line, ...attrsOf(u) })
  }
  return { export: c.name, props, uses, destructured: !!binding }
}

const lit = (v: Literal): string =>
  typeof v === "string" ? JSON.stringify(v) : typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${lit(x)}`).join(", ")} }` : String(v)

/** A new default for one prop, written into the component's own file: every composition that uses it without
 *  passing the prop changes. */
export function setDefault(dir: string, file: string, exp: string, prop: string, value: Literal): { file: string } {
  const abs = path.join(dir, file)
  const src = parse(abs)
  const c = componentsIn(src).find((f) => f.name === exp)
  const binding = c?.param && ts.isObjectBindingPattern(c.param.name) ? c.param.name : undefined
  if (!binding) throw new Error(`${exp} doesn't destructure its props, so it has no defaults to change`)
  const el = binding.elements.find((e) => (e.propertyName?.getText(src) ?? e.name.getText(src)) === prop)
  const text = src.getFullText()
  let next: string
  if (el?.initializer) next = text.slice(0, el.initializer.getStart(src)) + lit(value) + text.slice(el.initializer.getEnd())
  else if (el) next = text.slice(0, el.getEnd()) + ` = ${lit(value)}` + text.slice(el.getEnd())
  else {
    // not destructured yet: added at the end of the pattern
    const last = binding.elements.at(-1)
    const at = last ? last.getEnd() : binding.getStart(src) + 1
    next = text.slice(0, at) + `${last ? ", " : " "}${prop} = ${lit(value)}` + text.slice(at)
  }
  writeFileSync(abs, next)
  return { file }
}

/** The next free version name: NAME-vN.tsx past every one that exists. */
function freeNext(abs: string): string {
  const m = abs.match(/^(.*?)(?:-v(\d+))?\.tsx$/)!
  let n = Number(m[2] ?? 1) + 1
  while (existsSync(`${m[1]}-v${n}.tsx`)) n++
  return `${m[1]}-v${n}.tsx`
}

/** One use's values changed, written as its composition's next version (NAME-vN.tsx): the use at `line` gets `set`,
 *  and a prop set to null is taken off it. */
export function setUse(dir: string, componentFile: string, exp: string, use: { file: string; line: number }, set: Record<string, Literal | null>): { file: string } {
  const abs = path.join(dir, use.file)
  const src = parse(abs)
  const tag = localName(src, abs, path.join(dir, componentFile), exp)
  if (!tag) throw new Error(`${use.file} doesn't import ${exp}`)
  const u = jsxUses(src, tag).find((x) => x.line === use.line)
  if (!u) throw new Error(`no <${tag}> on line ${use.line} of ${use.file}: it may have changed since the page read it`)
  const text = src.getFullText()
  // edits from the end back, so earlier positions hold
  const edits: { from: number; to: number; text: string }[] = []
  const attrs = u.node.attributes.properties.filter(ts.isJsxAttribute)
  for (const [name, v] of Object.entries(set)) {
    const a = attrs.find((x) => x.name.getText() === name)
    // a JSX string attribute takes no escapes: one with a quote or a backslash goes in as an expression
    const value = v === null || v === true ? null : typeof v === "string" ? (/["\\\n]/.test(v) ? `{${JSON.stringify(v)}}` : `"${v}"`) : `{${lit(v)}}`
    if (a && v === null) edits.push({ from: a.getFullStart(), to: a.getEnd(), text: "" })
    else if (a) edits.push({ from: a.getStart(src), to: a.getEnd(), text: value === null ? name : `${name}=${value}` })
    else if (v !== null) edits.push({ from: u.node.attributes.getEnd(), to: u.node.attributes.getEnd(), text: ` ${value === null ? name : `${name}=${value}`}` })
  }
  let next = text
  for (const e of edits.sort((a, b) => b.from - a.from)) next = next.slice(0, e.from) + e.text + next.slice(e.to)
  const out = freeNext(abs)
  writeFileSync(out, next)
  return { file: path.relative(dir, out) }
}

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const sh = (cmd: string, args: string[], cwd: string) =>
  new Promise<string>((ok, fail) => execFile(cmd, args, { cwd, maxBuffer: 16 << 20 }, (err, out, e) => (err ? fail(new Error((out.match(/^REFUSED.*$/m)?.[0] ?? e.split("\n").filter((l) => l.trim() && !/\b(INFO|WARN|DEBUG)\b/.test(l)).slice(-3).join(" ")).slice(0, 500) || `raea render: exit ${err.code}`)) : ok(out))))

/** Stand-ins for its required props nothing gives (preview/standin.ts), as an object literal's code. */
const filled = (dir: string, file: string, exp: string, props: Record<string, Literal>) => {
  try {
    return standIns(componentProps(dir, file, [], exp).props, props)
  } catch {
    return "{}"
  }
}

/** The component alone, a still: a throwaway composition beside it renders <Component {...props} /> at one frame.
 *  Cached by the component file's time, the export, the props, the frame and the size. */
export async function preview(dir: string, file: string, exp: string, props: Record<string, Literal>, opts: { frame?: number; width?: number; height?: number } = {}): Promise<{ media: string }> {
  const abs = path.join(dir, file)
  const frame = Math.max(0, Math.round(opts.frame ?? 30))
  const w = opts.width ?? 1920
  const h = opts.height ?? 1080
  const key = createHash("sha1").update(JSON.stringify([abs, statSync(abs).mtimeMs, exp, props, frame, w, h])).digest("hex").slice(0, 16)
  const outDir = path.join(RENDERS, "previews")
  const png = path.join(outDir, `${key}.png`)
  const media = `renders/previews/${key}.png`
  if (existsSync(png)) return { media }
  mkdirSync(outDir, { recursive: true })
  const name = path.basename(file, ".tsx")
  // a dotfile, so the Compositions page (host/compositions.ts) never lists it
  const wrapper = path.join(path.dirname(abs), `.raea-preview-${name}-${key}.tsx`)
  const imp = exp === "default" ? `import Part from "./${name}"` : `import { ${exp} as Part } from "./${name}"`
  writeFileSync(
    wrapper,
    `${imp}\nimport { AbsoluteFill, Composition, registerRoot } from "raea"\n\nconst props = { ...${filled(dir, file, exp, props)}, ...${JSON.stringify(props)} }\n\nregisterRoot(() => (\n  <Composition id="preview" width={${w}} height={${h}} fps={30} durationInFrames={${frame + 1}} component={() => (\n    <AbsoluteFill>\n      <Part {...(props as never)} />\n    </AbsoluteFill>\n  )} />\n))\n`,
  )
  try {
    await sh(RAEA(), ["render", wrapper, "-o", png, "--frame", String(frame)], path.dirname(abs))
  } finally {
    rmSync(wrapper, { force: true })
  }
  return { media }
}
