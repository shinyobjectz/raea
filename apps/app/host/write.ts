// An agent writing a whole composition on the feed's host: a zoo function whose answer carries the file (`source`), its
// source parsed before raea bundles it, and a file that doesn't parse or that raea refuses sent back through the
// function's own re-ask with the error and its line.
import { writeFileSync } from "node:fs"
import ts from "typescript"
import type { Fn } from "../../../zoo/providers/fns.ts"
import { ask } from "./model.ts"

/** Syntax errors in a TSX source, with their lines, before raea is asked to bundle it. */
export function syntaxErrors(source: string): string[] {
  const out = ts.transpileModule(source, { fileName: "piece.tsx", reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 } })
  return (out.diagnostics ?? []).map((d) => {
    const at = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : undefined
    const line = at ? source.split("\n")[at.line] : ""
    return `${at ? `line ${at.line + 1}, column ${at.character + 1}: ` : ""}${ts.flattenDiagnosticMessageText(d.messageText, " ")}${line ? `\n    ${line.trim().slice(0, 200)}` : ""}`
  })
}

/** Hook calls outside any function (a module-level `const { fps } = useVideoConfig()`): React throws on them before the
 *  first frame with an error that doesn't say where. */
export function topLevelHooks(source: string): string[] {
  const file = ts.createSourceFile("piece.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (n: ts.Node) => {
    if (ts.isFunctionLike(n)) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)) {
      const at = file.getLineAndCharacterOfPosition(n.getStart())
      found.push(`line ${at.line + 1}: ${n.expression.text}() is called outside a component; hooks run only inside a component's body\n    ${source.split("\n")[at.line].trim().slice(0, 200)}`)
    }
    ts.forEachChild(n, visit)
  }
  visit(file)
  return found
}

// what raea and its parts export that a composition commonly forgets to import
const SDK: Record<string, string[]> = {
  "raea": ["AbsoluteFill", "Audio", "Composition", "Easing", "Img", "Mix", "Sequence", "Series", "Video", "interpolate", "interpolateColors", "registerRoot", "sao", "spring", "staticFile", "useCurrentFrame", "useVideoConfig"],
  "./components/reel": ["Ad", "Bed", "Callout", "Captions", "EndCard", "Follow", "Hook", "Phrases", "Shade", "StatCard", "Strike", "Take"],
  "raea/arena": ["Arena", "Banner", "Hint", "Score"],
  "raea/speech": ["Speech"],
}

/** The source with every SDK name it uses but doesn't import added to its import of that module (a fix the host makes
 *  itself rather than asking the model). */
export function withImports(source: string): string {
  const file = ts.createSourceFile("piece.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX)
  const declared = new Set<string>()
  const used = new Set<string>()
  const known = new Set(Object.values(SDK).flat())
  const imports = new Map<string, ts.ImportDeclaration>()
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) {
      const named = n.importClause?.namedBindings
      if (named && ts.isNamedImports(named)) named.elements.forEach((e) => declared.add(e.name.text))
      if (n.importClause?.name) declared.add(n.importClause.name.text)
      if (ts.isStringLiteral(n.moduleSpecifier) && n.moduleSpecifier.text in SDK && named && ts.isNamedImports(named) && !imports.has(n.moduleSpecifier.text)) imports.set(n.moduleSpecifier.text, n)
      return
    }
    if ((ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isParameter(n)) && n.name && ts.isIdentifier(n.name)) declared.add(n.name.text)
    if (ts.isIdentifier(n) && known.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) used.add(n.text)
    ts.forEachChild(n, visit)
  }
  visit(file)
  // the edits run from the end of the file back, so earlier offsets stay put
  const edits: { at: number; end: number; text: string }[] = []
  for (const [module, names] of Object.entries(SDK)) {
    const missing = [...used].filter((x) => names.includes(x) && !declared.has(x))
    if (!missing.length) continue
    const decl = imports.get(module)
    if (!decl) edits.push({ at: 0, end: 0, text: `import { ${missing.join(", ")} } from "${module}";\n` })
    else {
      const named = decl.importClause!.namedBindings as ts.NamedImports
      edits.push({ at: named.getStart(file), end: named.getEnd(), text: `{ ${[...named.elements.map((e) => e.getText(file)), ...missing].join(", ")} }` })
    }
  }
  return edits.sort((x, y) => y.at - x.at).reduce((src, e) => src.slice(0, e.at) + e.text + src.slice(e.end), source)
}

// raea's errors that don't say what to change, with what they mean
const HINTS: [RegExp, string][] = [[/ReactSharedInternals\.H\.useContext|Invalid hook call/, "a hook (useCurrentFrame, useVideoConfig, ...) is called outside a component's body; move it inside the component that uses it"]]

/** Asks `fn` for the file, writes each answer's source to `tsx` and hands it to `render` (raea); what fails (no
 *  registerRoot, a syntax error, a hook outside a component, raea's refusal, then the caller's own `more`) goes back as
 *  the answer's problems, eight answers at most. */
export async function writeUntilItRenders<I, O extends { source: string }, R>(fn: Fn<I, O>, input: I, a: { what: string; tsx: string; render: (tsx: string, out: O) => Promise<R>; more?: (out: O) => string[] }) {
  let rendered: R | undefined
  let attempt = 0
  const check = async (out: O): Promise<string[]> => {
    attempt++
    const errors = await written(out, a.tsx, async () => void (rendered = await a.render(a.tsx, out)))
    const all = errors.length ? errors : (a.more?.(out) ?? [])
    if (all.length) console.log(`[write] ${a.what}, attempt ${attempt} failed: ${all.join(" | ").replace(/\n/g, " | ").slice(0, 400)}`)
    return all
  }
  const { out } = await ask(fn, input, { what: a.what, check, reasks: 7 })
  return { out, rendered: rendered as R }
}

/** What's wrong with an answer's file, after writing it (its SDK imports filled in) and rendering it; none once it renders. */
export async function written(out: { source: string }, tsx: string, render: () => Promise<void>): Promise<string[]> {
  if (!out.source.includes("registerRoot")) return ["source: the file has no composition with a registerRoot"]
  const syntax = syntaxErrors(out.source)
  if (!syntax.length) out.source = withImports(out.source)
  writeFileSync(tsx, out.source)
  if (syntax.length) return [`source doesn't parse:\n${syntax.slice(0, 5).join("\n")}`]
  const hooks = topLevelHooks(out.source)
  if (hooks.length) return hooks
  try {
    await render()
    return []
  } catch (e) {
    const msg = (e as Error).message
    const hint = HINTS.find(([re]) => re.test(msg))?.[1]
    return [`raea refused it: ${msg}${hint ? `\nWhat it means: ${hint}` : ""}`]
  }
}
