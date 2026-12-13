// The whole Solar line set, for marks (form/MarkField.tsx "All icons", ui/Mark.tsx): its list read once from
// public/icons/solar-linear.json (vite.config.ts solarIcons), and an icon's svg body drawn as React elements. Not
// innerHTML: raea's window draws only what React builds, and a stored body is data, so only drawing tags and
// attributes are kept.
import { createElement, type ReactNode } from "react"

/** The list, by name ("folder-with-files"): read on first use, kept for the page's life; empty when it can't be read. */
let list: Promise<Record<string, string>> | undefined
export function solarIcons(): Promise<Record<string, string>> {
  const read: Promise<Record<string, string>> = (list ??= fetch(`${import.meta.env.BASE_URL}icons/solar-linear.json`)
    .then((r) => (r.ok ? (r.json() as Promise<{ icons?: Record<string, string> }>) : {}))
    .then((j: { icons?: Record<string, string> }) => j.icons ?? {})
    .catch(() => {
      list = undefined
      return {}
    }))
  return read
}

/** The names matching every word of `query`, picks of `limit` at most; all of them, in order, for none. */
export function findIcons(names: string[], query: string, limit: number): string[] {
  const words = query.toLowerCase().split(/[\s-]+/).filter(Boolean)
  const hits = words.length ? names.filter((n) => words.every((w) => n.includes(w))) : names
  return hits.slice(0, limit)
}

const TAGS = new Set(["g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"])
const ATTRS = new Set([
  "d", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray",
  "stroke-dashoffset", "fill-rule", "clip-rule", "opacity", "fill-opacity", "stroke-opacity", "transform", "cx", "cy",
  "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points",
])
const camel = (a: string) => a.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

const drawn = new Map<string, ReactNode[]>()
/** An svg body's elements, drawn once per body. Anything not a drawing tag is skipped with its children. */
export function svgBody(body: string): ReactNode[] {
  const had = drawn.get(body)
  if (had) return had
  const root: ReactNode[] = []
  const stack: { tag: string; props: Record<string, string>; kids: ReactNode[]; keep: boolean }[] = []
  let n = 0
  for (const m of body.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g)) {
    const [, close, tag, attrs, self] = m
    if (close) {
      const open = stack.pop()
      if (!open) break
      const el = open.keep ? createElement(open.tag, { ...open.props, key: n++ }, ...open.kids) : null
      ;(stack.at(-1)?.kids ?? root).push(el)
      continue
    }
    const keep = TAGS.has(tag) && (stack.at(-1)?.keep ?? true)
    const props: Record<string, string> = {}
    for (const [, k, v] of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) if (ATTRS.has(k)) props[camel(k)] = v
    if (self) (stack.at(-1)?.kids ?? root).push(keep ? createElement(tag, { ...props, key: n++ }) : null)
    else stack.push({ tag, props, kids: [], keep })
  }
  drawn.set(body, root)
  return root
}

/** A Solar line icon from its body, at `size` px, in the current colour. */
export function SolarSvg({ body, size, className }: { body: string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
      {svgBody(body)}
    </svg>
  )
}
