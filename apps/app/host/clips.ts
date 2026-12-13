// A listen item's clips moved, trimmed or re-gained on its tracks, written back into the composition (docs/handoff/
// feed.md, Next: tools on listen items, step 3). The manifest keys a clip by its element, which the TSX doesn't name,
// so the host finds its <Audio> by what it plays: a sao() sound by its prompt, a file by its name. A clip moved is its
// own <Sequence>'s `from` moved (an <Audio> alone in a Sequence), or the <Audio> put in one; its start trimmed is its
// startFrom; its length is that Sequence's durationInFrames; its gain is its gainDb (a volume becomes one); a sao()
// sound re-prompted is its prompt rewritten, which the next render makes anew (a sound is cached by its prompt).
import ts from "typescript"

/** a clip on the tracks, in seconds of the render, and its gain in dB */
export interface ClipSpan {
  start: number
  end: number
  /** seconds into its source at its start */
  offset: number
  gainDb: number
}
/** one clip changed: what it plays (the manifest's src, and a sao() sound's prompt), and the clip before and after */
export interface ClipEdit {
  src: string
  prompt?: string
  from: ClipSpan
  to: ClipSpan
  /** a sao() sound's new prompt */
  prompt2?: string
}

const parse = (src: string) => ts.createSourceFile("c.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
type Splice = [start: number, end: number, text: string]
const close = (a: number, b: number) => Math.abs(a - b) < 1e-3
const r1 = (n: number) => Math.round(n * 10) / 10

function walk(node: ts.Node, f: (n: ts.Node) => void) {
  f(node)
  node.forEachChild((c) => walk(c, f))
}

/** the names raea's Audio, Sequence, Composition and sao go by in this file */
function names(sf: ts.SourceFile): Record<string, string> {
  const out: Record<string, string> = {}
  for (const st of sf.statements) {
    // raea/music has a Sequence of its own, of steps
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || /\/music$/.test(st.moduleSpecifier.text)) continue
    const named = st.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    for (const el of named.elements) out[el.name.text] = (el.propertyName ?? el.name).text
  }
  return out
}

type Tag = ts.JsxSelfClosingElement | ts.JsxOpeningElement
const attr = (t: Tag, k: string) => t.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === k)
/** an attribute's value when it's a number written out ({60}, {-4}), else undefined */
function num(a: ts.JsxAttribute | undefined): number | undefined {
  const e = a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
  if (!e) return undefined
  if (ts.isNumericLiteral(e)) return Number(e.text)
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(e.operand)) return -Number(e.operand.text)
  return undefined
}
/** `k={v}` set on a tag: its value replaced, or the attribute added after the tag's last */
function setAttr(t: Tag, k: string, v: number): Splice {
  const a = attr(t, k)
  if (a) return [a.getStart(), a.getEnd(), `${k}={${v}}`]
  const end = t.attributes.getEnd()
  return [end, end, ` ${k}={${v}}`]
}

/** the file's frame rate: its <Composition>'s fps, written out */
function fpsOf(sf: ts.SourceFile, n: Record<string, string>): number {
  let fps: number | undefined
  walk(sf, (x) => {
    if ((ts.isJsxSelfClosingElement(x) || ts.isJsxOpeningElement(x)) && n[x.tagName.getText()] === "Composition") fps ??= num(attr(x, "fps"))
  })
  if (!fps) throw new Error("the <Composition>'s fps isn't written out as a number")
  return fps
}

const base = (p: string) => p.split("/").pop()!
/** The <Audio> that plays this clip: the sao() call with its prompt, or the file of its name. */
function audioOf(sf: ts.SourceFile, n: Record<string, string>, e: ClipEdit): { a: ts.JsxSelfClosingElement; prompt?: ts.StringLiteralLike } {
  const found: { a: ts.JsxSelfClosingElement; prompt?: ts.StringLiteralLike }[] = []
  walk(sf, (x) => {
    if (!ts.isJsxSelfClosingElement(x) || n[x.tagName.getText()] !== "Audio") return
    const init = attr(x, "src")?.initializer
    const v = init && ts.isJsxExpression(init) ? init.expression : init
    if (!v) return
    if (e.prompt) {
      const p = ts.isCallExpression(v) && ts.isIdentifier(v.expression) && n[v.expression.text] === "sao" ? v.arguments[0] : undefined
      if (p && ts.isStringLiteralLike(p) && p.text === e.prompt) found.push({ a: x, prompt: p })
    } else if (ts.isStringLiteralLike(v) && base(v.text) === base(e.src)) found.push({ a: x })
  })
  const what = e.prompt ? `sao("${e.prompt}")` : base(e.src)
  if (!found.length) throw new Error(`no <Audio> plays ${what} in this composition (a src written out is needed to edit it here)`)
  if (found.length > 1) throw new Error(`${found.length} <Audio>s play ${what}: give each its own sound to edit one`)
  return found[0]
}

/** the <Sequence> an <Audio> is alone in, if it is */
function ownSequence(a: ts.JsxSelfClosingElement, n: Record<string, string>): ts.JsxElement | undefined {
  const p = a.parent
  if (!ts.isJsxElement(p) || n[p.openingElement.tagName.getText()] !== "Sequence") return undefined
  const kids = p.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces))
  return kids.length === 1 ? p : undefined
}

/** The composition with the tracks' clip edits written into its <Audio>s. */
export function withClips(src: string, edits: ClipEdit[]): string {
  const sf = parse(src)
  const n = names(sf)
  const fps = fpsOf(sf, n)
  const frames = (s: number) => Math.round(s * fps)
  const splices: Splice[] = []
  for (const e of edits) {
    const { a, prompt } = audioOf(sf, n, e)
    if (e.prompt2 !== undefined && e.prompt2 !== e.prompt) {
      if (!prompt) throw new Error(`${base(e.src)} isn't a sao() sound: only a made sound takes a new prompt`)
      if (!e.prompt2.trim()) throw new Error("a sound's prompt can't be empty")
      splices.push([prompt.getStart(sf), prompt.getEnd(), JSON.stringify(e.prompt2.trim())])
    }
    const moved = frames(e.to.start) - frames(e.from.start)
    const length = frames(e.to.end) - frames(e.to.start)
    const lengthened = length !== frames(e.from.end) - frames(e.from.start)
    // its start trimmed: the source starts later by as much
    const trimmed = frames(e.to.offset) - frames(e.from.offset)
    if (trimmed) {
      const was = num(attr(a, "startFrom")) ?? (attr(a, "startFrom") ? undefined : 0)
      if (was === undefined) throw new Error(`the <Audio> playing ${base(e.src)} has a startFrom that isn't a number`)
      splices.push(setAttr(a, "startFrom", Math.max(0, was + trimmed)))
    }
    if (moved || lengthened) {
      const seq = ownSequence(a, n)
      if (seq) {
        const tag = seq.openingElement
        const from = num(attr(tag, "from")) ?? (attr(tag, "from") ? undefined : 0)
        if (from === undefined) throw new Error(`the <Sequence> around ${base(e.src)} has a from that isn't a number`)
        if (moved) splices.push(setAttr(tag, "from", from + moved))
        if (lengthened) splices.push(setAttr(tag, "durationInFrames", length))
      } else {
        if (moved < 0) throw new Error(`the <Audio> playing ${base(e.src)} isn't in a Sequence of its own to move earlier`)
        const seq = Object.keys(n).find((k) => n[k] === "Sequence")
        if (!seq) throw new Error(`moving ${base(e.src)} needs Sequence imported from raea`)
        splices.push([a.getStart(), a.getStart(), `<${seq} from={${moved}}${lengthened ? ` durationInFrames={${length}}` : ""} layout="none">`])
        splices.push([a.getEnd(), a.getEnd(), `</${seq}>`])
      }
    }
    if (!close(e.to.gainDb, e.from.gainDb)) {
      const d = e.to.gainDb - e.from.gainDb
      const g = attr(a, "gainDb")
      const v = attr(a, "volume")
      if (g) {
        const was = num(g)
        if (was === undefined) throw new Error(`the <Audio> playing ${base(e.src)} has a gainDb that changes over time: change it in the file`)
        splices.push(setAttr(a, "gainDb", r1(was + d)))
      } else if (v) {
        const was = num(v)
        if (was === undefined || was <= 0) throw new Error(`the <Audio> playing ${base(e.src)} has a volume that changes over time: change it in the file`)
        // gainDb wins over volume: the volume goes, its decibels carried into the gainDb
        splices.push([v.getStart(), v.getEnd(), `gainDb={${r1(20 * Math.log10(was) + d)}}`])
      } else splices.push(setAttr(a, "gainDb", r1(d)))
    }
  }
  let out = src
  for (const [s, e, t] of splices.sort((x, y) => y[0] - x[0])) out = out.slice(0, s) + t + out.slice(e)
  return out
}
