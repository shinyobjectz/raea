// A part drawn into a scene from its inspector (raea docs/scene-feed.feature SF6): a primitive laid out on a surface
// with the pointer becomes an element in the scene's own file, beside the part it was drawn on, written as raea's
// 3D is written by hand (a Mesh3d with its shape and a plain material) and with the imports it needs. The file is the
// document: nothing is kept anywhere else, and the write is undone as any other (jsx.ts).
import { readFileSync } from "node:fs"
import ts from "typescript"
import { elementNode, remember } from "../preview/jsx.ts"
import { applyEdits, type Edit, importEdits, linesAbove, type Vec3 } from "./place.ts"

export type Shape = "box" | "sphere" | "cylinder" | "cone" | "plane"
export const SHAPES: Shape[] = ["box", "sphere", "cylinder", "cone", "plane"]

export interface Drawn {
  shape: Shape
  /** the middle of its base, where it stands on the surface it was drawn on (metres, the scene's space) */
  base: Vec3
  /** its width (x), height (y) and depth (z), metres */
  size: Vec3
  /** radians about y */
  turn?: number
  name?: string
  color?: string
}

const n = (v: number) => String(Math.round(v * 1e3) / 1e3 || 0)

/** The element's text for a drawn part, its children indented by `pad` + two spaces. Its origin is its own middle,
 *  so it stands with its base on `base`. */
export function elementText(d: Drawn, pad: string): { text: string; imports: { name: string; from: string }[] } {
  const [w, h, depth] = d.size.map((v) => Math.max(0.001, v))
  const flat = d.shape === "plane"
  const y = d.base[1] + (flat ? 0.001 : h / 2)
  const r = Math.max(w, depth) / 2
  const [tag, shape] =
    d.shape === "box" ? ["Cuboid", `<Cuboid half_size={[${n(w / 2)}, ${n(h / 2)}, ${n(depth / 2)}]} />`]
    : d.shape === "sphere" ? ["Sphere", `<Sphere radius={${n(r)}} />`]
    : d.shape === "cylinder" ? ["Cylinder", `<Cylinder radius={${n(r)}} half_height={${n(h / 2)}} />`]
    : d.shape === "cone" ? ["Cone", `<Cone radius={${n(r)}} height={${n(h)}} />`]
    : ["Plane3d", `<Plane3d half_size={[${n(w / 2)}, ${n(depth / 2)}]} />`]
  // a sphere stands on its lowest point: its middle is a radius up
  const up = d.shape === "sphere" ? d.base[1] + r : y
  const turn = d.turn ? `.withRotation(Quat.fromEuler("XYZ", 0, ${n(d.turn)}, 0))` : ""
  const name = d.name ? ` name=${JSON.stringify(d.name)}` : ""
  const text = [
    `<Mesh3d${name} transform={Transform.fromXyz(${n(d.base[0])}, ${n(up)}, ${n(d.base[2])})${turn}}>`,
    `${pad}  ${shape}`,
    `${pad}  <StandardMaterial base_color=${JSON.stringify(d.color ?? "#9aa1ab")} perceptual_roughness={0.8} />`,
    `${pad}</Mesh3d>`,
  ].join("\n")
  return { text, imports: [{ name: "Mesh3d", from: "raea/mesh" }, { name: tag, from: "raea/mesh" }, { name: "StandardMaterial", from: "raea/pbr" }, { name: "Transform", from: "raea/transform" }, ...(d.turn ? [{ name: "Quat", from: "raea/transform" }] : [])] }
}

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment
const isJsx = (x: ts.Node): x is Jsx => ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)

/** The JSX node an opening element belongs to. */
const whole = (el: ts.JsxOpeningElement | ts.JsxSelfClosingElement): Jsx => (ts.isJsxOpeningElement(el) ? el.parent : el)

/** The first 3D part written in the file: a camera, a light, a mesh, a model. Where a drawn part goes when nothing
 *  was pointed at. */
function first3d(s: ts.SourceFile): Jsx | null {
  let hit: Jsx | null = null
  const walk = (x: ts.Node) => {
    if (hit) return
    if (ts.isJsxOpeningElement(x) || ts.isJsxSelfClosingElement(x)) {
      if (/^(Camera3d|Mesh3d|Mesh|Model|Group|Entity|SceneRoot)$|Light$/.test(x.tagName.getText(s))) return void (hit = whole(x))
    }
    ts.forEachChild(x, walk)
  }
  walk(s)
  return hit
}

/** The names the file's parts already have, so a drawn one's is its own. */
export function namesIn(text: string): Set<string> {
  return new Set([...text.matchAll(/\bname=(?:"([^"]+)"|\{"([^"]+)"\})/g)].map((m) => m[1] ?? m[2]))
}

/** `d` written into `file` beside the part at line:col (0, 0: beside the file's first 3D part): after that part where
 *  it stands among its component's top-level parts, so the drawn one is in the scene's own space and not inside a
 *  group that turns or moves. Returns where it was written (its stamp), and how many lines were added above the
 *  parts already there. */
export function drawAt(file: string, line: number, col: number, d: Drawn): { line: number; col: number; name: string; shift: number } {
  const text = readFileSync(file, "utf8")
  const s = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const el = line > 0 ? elementNode(s, line, col) : null
  let at: Jsx | null = el ? whole(el) : first3d(s)
  if (!at) throw new Error("this file has no 3D part to draw beside")
  // up to the part that sits directly under the component's outermost element (or is it)
  while (isJsx(at.parent) && isJsx(at.parent.parent)) at = at.parent
  const names = namesIn(text)
  let name = d.name ?? d.shape
  for (let i = 1; names.has(name); i++) name = `${d.name ?? d.shape}-${i}`
  const start = at.getStart(s)
  const lineStart = text.lastIndexOf("\n", start - 1) + 1
  const pad = /^[ \t]*/.exec(text.slice(lineStart, start))![0]
  const made = elementText({ ...d, name }, pad)
  const edits: Edit[] = [{ from: at.getEnd(), to: at.getEnd(), text: `\n${pad}${made.text}` }, ...importEdits(s, made.imports)]
  const imports = edits.slice(1)
  const shift = linesAbove(imports, start)
  remember(file, text, applyEdits(text, edits))
  // the new element starts on the line after the part it follows
  const endLine = s.getLineAndCharacterOfPosition(at.getEnd()).line + 1
  return { line: endLine + 1 + shift, col: pad.length + 1, name, shift }
}

/** The part at line:col taken out of the file (a drawn part removed again); its whole element, and the line it had
 *  when nothing else is on it. */
export function removeAt(file: string, line: number, col: number): { removed: boolean } {
  const text = readFileSync(file, "utf8")
  const s = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const el = elementNode(s, line, col)
  if (!el) throw new Error("that part isn't at that place in the file any more")
  const node = whole(el)
  if (!isJsx(node.parent)) throw new Error("that is the scene's outermost element: it can't be removed here")
  let from = node.getStart(s)
  let to = node.getEnd()
  const lineStart = text.lastIndexOf("\n", from - 1) + 1
  const lineEnd = text.indexOf("\n", to)
  if (!text.slice(lineStart, from).trim() && !text.slice(to, lineEnd < 0 ? text.length : lineEnd).trim()) {
    from = lineStart
    to = lineEnd < 0 ? text.length : lineEnd + 1
  }
  remember(file, text, text.slice(0, from) + text.slice(to))
  return { removed: true }
}
