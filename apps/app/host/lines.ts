// A listen item's lines reworded on its tracks, written back into the composition (docs/handoff/feed.md, Next: tools on
// listen items, step 3). The manifest gives a line by what it says, so the host finds that text written out once in
// the file (a <Speech text="..."> or a line's `text: "..."`) and writes the new words in its place; the next render
// says them anew (a line is made and cached by its text).
import ts from "typescript"

/** a line as it was said, and its new words */
export interface LineEdit {
  from: string
  to: string
}

/** The composition with its lines' words changed. */
export function withLines(src: string, edits: LineEdit[]): string {
  const sf = ts.createSourceFile("c.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const splices: [number, number, string][] = []
  for (const e of edits) {
    if (!e.to.trim()) throw new Error(`"${e.from}" can't be reworded to nothing: remove its <Speech> in the file`)
    const found: ts.StringLiteralLike[] = []
    const walk = (n: ts.Node) => {
      if (ts.isStringLiteralLike(n) && n.text === e.from) {
        // a `text` attribute or property: the words of a line, not some other string that matches them
        const p = n.parent
        const named = ts.isJsxAttribute(p) ? p.name.getText(sf) : ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent) ? p.parent.name.getText(sf) : ts.isPropertyAssignment(p) ? p.name.getText(sf) : undefined
        if (named === "text") found.push(n)
      }
      n.forEachChild(walk)
    }
    walk(sf)
    if (!found.length) throw new Error(`the line "${e.from}" isn't written out in this composition (its text is made at run time?)`)
    if (found.length > 1) throw new Error(`"${e.from}" is written ${found.length} times: reword it in the file`)
    splices.push([found[0].getStart(sf), found[0].getEnd(), JSON.stringify(e.to.trim())])
  }
  let out = src
  for (const [s, e, t] of splices.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + t + out.slice(e)
  return out
}
