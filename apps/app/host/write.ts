// An agent writing a whole composition on the feed's host: the model answers with a few header lines and the file in a
// fenced block (a long file reads better there than escaped inside JSON), the source is parsed before raea bundles it,
// and a file that doesn't parse or that raea refuses goes back to the model with the error and its line.
import { writeFileSync } from "node:fs"
import ts from "typescript"
import { askText } from "./director.ts"

/** The model's answer: `KEY: value` header lines (THOUGHT, REPLY, ...), then the file in a fenced block. */
export function parseWritten(text: string): { head: Record<string, string>; source?: string } {
  const head: Record<string, string> = {}
  for (const [, key, value] of text.split("```")[0].matchAll(/^([A-Z]+):\s*(.+)$/gm)) head[key.toLowerCase()] = value.trim()
  return { head, source: text.match(/```[\w-]*\n([\s\S]*?)\n```/)?.[1] }
}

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

const FIX = `The composition you wrote doesn't run. Fix what the error names and change nothing else. Answer in the same form.`

/** Asks for the file, writes it to `tsx`, and hands it to `render` (raea), eight tries at most. */
export async function writeUntilItRenders<R>(a: { system: string; ctx: string; user: string; purpose: string; tsx: string; render: (tsx: string, head: Record<string, string>) => Promise<R> }) {
  // a little cooler than the default: long files come back with fewer slips
  const T = 0.4
  let out = parseWritten(await askText(a.system, a.ctx, a.user, a.purpose, false, T))
  for (let attempt = 0; ; attempt++) {
    let error: string
    if (!out.source?.includes("registerRoot")) error = "the answer had no composition with a registerRoot in a ```tsx block"
    else {
      const syntax = syntaxErrors(out.source)
      if (!syntax.length) out.source = withImports(out.source)
      writeFileSync(a.tsx, out.source)
      const hooks = syntax.length ? [] : topLevelHooks(out.source)
      if (syntax.length) error = `it doesn't parse:\n${syntax.slice(0, 5).join("\n")}`
      else if (hooks.length) error = hooks.join("\n")
      else {
        try {
          return { head: out.head, rendered: await a.render(a.tsx, out.head) }
        } catch (e) {
          const msg = (e as Error).message
          const hint = HINTS.find(([re]) => re.test(msg))?.[1]
          error = `raea refused it: ${msg}${hint ? `\nWhat it means: ${hint}` : ""}`
        }
      }
    }
    console.log(`[write] ${a.purpose}, attempt ${attempt + 1} failed: ${error.replace(/\n/g, " | ").slice(0, 400)}`)
    if (attempt >= 7) throw new Error(`the composition didn't render after ${attempt + 1} tries: ${error.slice(0, 400)}`)
    out = parseWritten(await askText(a.system, a.ctx, `${a.user}\n\nYour composition:\n\`\`\`tsx\n${out.source ?? ""}\n\`\`\`\n\n${FIX}\nThe error: ${error}`, `${a.purpose}, fix ${attempt + 1}`, false, T))
  }
}
