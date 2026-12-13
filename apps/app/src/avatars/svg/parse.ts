// An "svg" avatar's drawing, read once into a tree of the elements a face may draw (docs/avatars.md). It's parsed here,
// not by the page (no innerHTML, no DOMParser: raea's window has neither for SVG), and kept to an allow-list, so a
// collection from a file or a plugin draws shapes and nothing else: no scripts, no handlers, no outside links. What
// would run or reach out is refused, naming it; what's only unsupported (a title, metadata, a class, an editor's own
// attributes) is left out quietly, so a drawing exported from Figma or Illustrator works as it comes.
import { PAINT_NAMES } from "../tones"

export interface El {
  tag: string
  attrs: Record<string, string>
  kids: El[]
}

export interface Drawing {
  /** what's inside the <svg> */
  kids: El[]
  /** the parts it names (data-part), which the rig moves */
  parts: Set<string>
  /** it draws in its tone ({base}, {light}, ...) */
  tinted: boolean
}

const TAGS = new Set(["g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "use", "filter", "feGaussianBlur", "feOffset", "feFlood", "feComposite", "feMerge", "feMergeNode", "feColorMatrix", "feBlend"])
/** never drawn: a drawing that has one is refused */
const REFUSED = new Set(["script", "foreignObject", "iframe", "image", "a", "animate", "animateTransform", "animateMotion", "set", "audio", "video", "object", "embed", "style"])
const ATTRS = new Set([
  "id", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points", "transform", "opacity", "display", "visibility",
  "fill", "fill-opacity", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-opacity", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "paint-order",
  "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "fx", "fy", "fr", "spreadMethod",
  "clip-path", "mask", "clipPathUnits", "maskUnits", "maskContentUnits", "filter", "filterUnits", "primitiveUnits",
  "stdDeviation", "dx", "dy", "in", "in2", "result", "operator", "values", "type", "mode", "flood-color", "flood-opacity", "k1", "k2", "k3", "k4",
  "href", "xlink:href", "data-part",
])
/** style="..." properties kept, as the attributes they are */
const STYLE = new Set(["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-opacity", "opacity", "stop-color", "stop-opacity", "display", "visibility", "clip-path", "mask", "filter", "paint-order"])

/** The parts the rig moves (head/motion.ts), as a drawing names them. */
export const PARTS = ["back", "head", "face", "spec", "eyes", "nose", "open", "happy", "tongue", "blush", "ear-0", "ear-1", "ear-2", "ear-3", "eye-0", "eye-1", "eye-2", "eye-3", "pupil-0", "pupil-1", "pupil-2", "pupil-3", "flap-0", "flap-1"]
const PART_SET = new Set(PARTS)

const MAX = { chars: 64_000, elements: 1500, depth: 24 }

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const decode = (v: string) =>
  v.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m)))

/** A value that would run or reach outside the drawing. */
function unsafe(name: string, v: string): string | null {
  if (/^on/i.test(name)) return `${name} (a handler)`
  if (/javascript:|vbscript:|expression\s*\(|@import/i.test(v)) return `${name}="${v.slice(0, 40)}"`
  for (const m of v.matchAll(/url\(\s*['"]?([^'")]*)['"]?\s*\)/gi)) if (!m[1].startsWith("#")) return `${name} links outside the drawing (${m[1].slice(0, 40)})`
  if ((name === "href" || name === "xlink:href") && !v.startsWith("#")) return `${name} links outside the drawing (${v.slice(0, 40)})`
  return null
}

/** Reads a drawing; throws an Error saying what's wrong. */
export function parseDrawing(src: string): Drawing {
  if (src.length > MAX.chars) throw new Error(`the drawing is ${src.length} characters; keep it under ${MAX.chars}`)
  const parts = new Set<string>()
  let tinted = false
  let count = 0
  const top: El = { tag: "#top", attrs: {}, kids: [] }
  const stack: { el: El; keep: boolean }[] = [{ el: top, keep: true }]
  const tag = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[|<!DOCTYPE[^>]*>|<\/\s*([\w:-]+)\s*>|<([\w:-]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/gi
  let m: RegExpExecArray | null
  while ((m = tag.exec(src))) {
    const [all, close, open, rawAttrs = "", self] = m
    if (all.startsWith("<![CDATA[")) throw new Error("the drawing has CDATA; avatars draw shapes only")
    if (all.startsWith("<!") || all.startsWith("<?")) continue
    if (close) {
      // close up to the matching open element
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i].el.tag === close.replace(/^svg:/, "")) {
          stack.length = i
          break
        }
      continue
    }
    const name = open.replace(/^svg:/, "")
    if (REFUSED.has(name)) throw new Error(`the drawing has <${name}>; avatars draw shapes only`)
    const parent = stack[stack.length - 1]
    if (stack.length > MAX.depth) throw new Error(`the drawing nests deeper than ${MAX.depth}`)
    if (++count > MAX.elements) throw new Error(`the drawing has more than ${MAX.elements} elements`)
    const attrs: Record<string, string> = {}
    for (const a of rawAttrs.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
      const key = a[1]
      const value = decode(a[2] ?? a[3] ?? "")
      const bad = unsafe(key, value)
      if (bad) throw new Error(`the drawing has ${bad}; avatars draw shapes only`)
      if (key === "style") {
        for (const decl of value.split(";")) {
          const [k, ...v] = decl.split(":")
          const prop = k?.trim().toLowerCase()
          const val = v.join(":").trim()
          if (prop && STYLE.has(prop) && val) {
            const bad2 = unsafe(prop, val)
            if (bad2) throw new Error(`the drawing has ${bad2}; avatars draw shapes only`)
            attrs[prop] = val
          }
        }
      } else if (ATTRS.has(key) || (name === "svg" && key === "viewBox")) attrs[key] = value
    }
    // what kind of element: the drawing's root, one it draws, or one left out (and all inside it)
    const keep = parent.keep && (name === "svg" ? parent.el === top : TAGS.has(name))
    const el: El = { tag: name, attrs, kids: [] }
    if (keep) {
      const part = attrs["data-part"]
      if (part !== undefined) {
        if (!PART_SET.has(part)) throw new Error(`data-part="${part}" isn't a part the rig moves (${PARTS.join(", ")})`)
        if (parts.has(part)) throw new Error(`data-part="${part}" is on two elements`)
        parts.add(part)
      }
      for (const [k, v] of Object.entries(attrs))
        for (const t of v.matchAll(/\{(\w+)\}/g)) {
          if (!(PAINT_NAMES as string[]).includes(t[1])) throw new Error(`${k}="${v}" names {${t[1]}}, not a tone colour (${PAINT_NAMES.map((p) => `{${p}}`).join(", ")})`)
          tinted = true
        }
      parent.el.kids.push(el)
    }
    if (!self) stack.push({ el, keep })
  }
  const root = top.kids[0]
  if (!root || root.tag !== "svg") throw new Error("the drawing is one <svg> element")
  const box = (root.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number)
  if (box.join(" ") !== "0 0 100 100") throw new Error(`the drawing's viewBox is "0 0 100 100" (it's "${root.attrs.viewBox ?? "missing"}"): faces are drawn in a 100 x 100 box, chin near y 88`)
  return { kids: root.kids, parts, tinted }
}
