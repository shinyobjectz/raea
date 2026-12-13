import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { expect, test } from "vitest"

// Every string the page or the host shows that says "this Mac" ("another Mac", "your Mac") or a shortcut's ⌘⌥⇧⌃ goes
// through osWords (src/lib/machine.ts), so it says this PC and Ctrl on Windows. Comments and tests don't count; nor do
// the strings below, each Mac-only by what it's about
const APP = path.resolve(import.meta.dirname, "..")
const MAC = /\b(this|This|another|Another|your|Your) Mac\b|[⌘⌥⇧⌃]/
const MAC_ONLY: Record<string, string[]> = {
  // the words themselves, and the system they're chosen by
  "src/lib/machine.ts": ["⌃", "⌘", "⌥", "⇧"],
  // storage_status's description by the host's own navigator (this file imports nothing: raea's tools/skills.sh)
  "src/acp/protocol.ts": ["this Mac"],
  // macOS refusing the keychain write, said only on a Mac (OS === "mac")
  "host/auth.ts": ["You signed in, but this Mac's keychain wouldn't keep the sign-in."],
  // an iCloud Photos picture's device: a Mac
  "host/library/fast.ts": ["another Mac"],
}

function files(dir: string): string[] {
  return readdirSync(path.join(APP, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "test" ? [] : files(rel)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$|\.d\.ts$/.test(e.name) ? [rel] : []
  })
}

/** what a file shows that says a Mac's words outside osWords: each string's or template part's text */
function unwrapped(rel: string): string[] {
  const src = readFileSync(path.join(APP, rel), "utf8")
  if (!MAC.test(src)) return []
  const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: string[] = []
  const inWords = (n: ts.Node) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && p.expression.getText(sf) === "osWords") return true
    return false
  }
  const notShown = (n: ts.Node) => {
    const p = n.parent
    return (
      ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p) ||
      (ts.isPropertyAssignment(p) && p.name === n) || (ts.isElementAccessExpression(p) && p.argumentExpression === n) ||
      (ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText(sf)))
    )
  }
  const visit = (n: ts.Node) => {
    const texts =
      ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n) ? [n.text]
      : ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)]
      : []
    for (const t of texts) if (MAC.test(t) && !inWords(n) && !notShown(n) && !(MAC_ONLY[rel] ?? []).some((k) => t.includes(k))) found.push(t.slice(0, 80))
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

test("every Mac word the page and the host show goes through osWords", () => {
  const all = [...files("src"), ...files("host")]
  expect(all.length).toBeGreaterThan(500)
  const left = all.flatMap((rel) => unwrapped(rel).map((t) => `${rel}: ${t}`))
  expect(left).toEqual([])
})
