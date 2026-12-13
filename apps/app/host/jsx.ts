// A composition's JSX read with the TypeScript compiler, shared by the hand edits (edit.ts) and the timeline's
// sequences (sequences.ts): the file parsed, its nodes walked, and its elements in the order they're written.
import ts from "typescript"

export type Jsx = ts.JsxElement | ts.JsxSelfClosingElement

export const parse = (src: string) => ts.createSourceFile("edit.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

export function walk(node: ts.Node, f: (n: ts.Node) => void) {
  f(node)
  node.forEachChild((c) => walk(c, f))
}

export const tagName = (n: ts.Node) =>
  ts.isJsxElement(n) ? n.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(n) ? n.tagName.getText() : undefined

/** The file's JSX elements in the order they're written, its <Nudge>s and <Transition>s left out (the wrappers the
 *  editor writes): an element's place in this list stays when one is wrapped around it or another, so a sitting's
 *  later edits find what the render's stamps named. */
export function elements(file: ts.SourceFile): Jsx[] {
  const out: Jsx[] = []
  walk(file, (n) => {
    if ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && tagName(n) !== "Nudge" && tagName(n) !== "Transition") out.push(n)
  })
  return out
}

export const attrsOf = (n: Jsx) => (ts.isJsxElement(n) ? n.openingElement : n).attributes.properties.filter(ts.isJsxAttribute)
export const tagNode = (n: Jsx) => (ts.isJsxElement(n) ? n.openingElement.tagName : n.tagName)

/** A prop's number when it's written as one (`{12}`, `{-3}`, `{1.5}`); NaN for an expression; undefined when absent. */
export function numberProp(n: Jsx, name: string): number | undefined {
  const a = attrsOf(n).find((x) => x.name.getText() === name)
  if (!a) return undefined
  const e = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
  if (!e) return NaN
  if (ts.isNumericLiteral(e)) return Number(e.text)
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) return -Number(e.operand.text)
  return NaN
}

/** `import { … } from "raea"` gains a name it lacks. */
export function importing(src: string, name: string): string {
  const file = parse(src)
  const decl = file.statements.find((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s) && (s.moduleSpecifier as ts.StringLiteral).text === "raea")
  const named = decl?.importClause?.namedBindings
  if (decl && named && ts.isNamedImports(named)) {
    if (named.elements.some((e) => e.name.text === name)) return src
    const last = named.elements[named.elements.length - 1]
    return `${src.slice(0, last.end)}, ${name}${src.slice(last.end)}`
  }
  return `import { ${name} } from "raea";\n${src}`
}
