// A listen item's buses turned up or down on its faders, written back into the composition (docs/handoff/feed.md,
// Next: tools on listen items, step 3). A bus is a Channel of raea/tone (`Tone.buses.music`), and its level is
// a top-level `Tone.buses.music.volume.value = -3;` in the file: the host reads those, sets the one it has, and adds a
// line after the imports for a bus that has none (importing the tone module when the file doesn't).
import ts from "typescript"

const parse = (src: string) => ts.createSourceFile("c.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const r1 = (n: number) => Math.round(n * 10) / 10

/** how this file reaches the buses: `Tone.buses` for `import * as Tone`, `buses` for `import { buses }` */
function busesName(sf: ts.SourceFile): string | undefined {
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !/\/tone$/.test(st.moduleSpecifier.text)) continue
    const b = st.importClause?.namedBindings
    if (b && ts.isNamespaceImport(b)) return `${b.name.text}.buses`
    if (b && ts.isNamedImports(b)) {
      const el = b.elements.find((e) => (e.propertyName ?? e.name).text === "buses")
      if (el) return el.name.text
    }
  }
  return undefined
}

interface Set {
  bus: string
  value: ts.Expression
  db?: number
}
/** each `<buses>.NAME.volume.value = N` at the file's top level */
function sets(sf: ts.SourceFile, via: string | undefined): Set[] {
  if (!via) return []
  const out: Set[] = []
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isBinaryExpression(st.expression) || st.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue
    const m = new RegExp(`^${via.replace(".", "\\.")}\\.(\\w+)\\.volume\\.value$`).exec(st.expression.left.getText(sf))
    if (!m) continue
    const v = st.expression.right
    const db = ts.isNumericLiteral(v) ? Number(v.text) : ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(v.operand) ? -Number(v.operand.text) : undefined
    out.push({ bus: m[1], value: v, db })
  }
  return out
}

/** The buses' levels the composition sets, in dB (a bus it doesn't set is at 0). */
export function busGains(src: string): Record<string, number> {
  const sf = parse(src)
  return Object.fromEntries(sets(sf, busesName(sf)).flatMap((s) => (s.db === undefined ? [] : [[s.bus, s.db]])))
}

/** The composition with these buses' levels set. */
export function withBusGains(src: string, gains: Record<string, number>): string {
  const sf = parse(src)
  let via = busesName(sf)
  let head = ""
  if (!via) {
    head = `import { buses } from "raea/tone";\n`
    via = "buses"
  }
  const have = sets(sf, via)
  const splices: [number, number, string][] = []
  const added: string[] = []
  for (const [bus, db] of Object.entries(gains)) {
    const s = have.find((x) => x.bus === bus)
    if (s && s.db === undefined) throw new Error(`the ${bus} bus's volume is worked out in the file: change it there`)
    if (s) splices.push([s.value.getStart(sf), s.value.getEnd(), String(r1(db))])
    else added.push(`${via}.${bus}.volume.value = ${r1(db)};\n`)
  }
  const imports = sf.statements.filter(ts.isImportDeclaration)
  const at = imports.length ? imports[imports.length - 1].getEnd() + 1 : 0
  if (head || added.length) splices.push([at, at, head + added.join("")])
  let out = src
  for (const [s, e, t] of splices.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e)
  return out
}
