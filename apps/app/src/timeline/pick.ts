// A colour picked from the picture (raea docs/timeline.feature TL7h), as CapCut's chroma key picker takes it: the key
// panel asks, the player's picture takes the press, and the colour is read from the clip's own file where the player
// is in it (host/colour.ts), before its key. This holds the ask between them and finds where a press lands on a
// picture that is placed, turned, scaled or mirrored.
import { useSyncExternalStore } from "react"

/** An ask for a colour from the picture: the clip it is for, and what to do with the colour. */
export interface ColourAsk {
  /** the clip's id */
  clip: string
  /** it is a project's file laid over the film (its own picture over the player's), not the film's */
  over: boolean
  /** the colour picked, as #rrggbb */
  done: (color: string) => void
}

let asking: ColourAsk | undefined
const heard = new Set<() => void>()

/** Asks the picture for a colour, or with none stops asking. */
export function askColour(a: ColourAsk | undefined) {
  asking = a
  for (const f of heard) f()
}

/** Whether the picture is being asked for a colour now (for a key handler, outside React). */
export const colourAsked = (): boolean => !!asking

/** The ask open now, if any. */
export function useColourAsk(): ColourAsk | undefined {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => asking,
    () => undefined,
  )
}

/** An affine matrix as CSS's matrix() holds it: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number]

const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]

/** A length of a transform's: px as it is, a percentage of `of` (the box's side it runs along). */
const length = (s: string, of: number) => (s.endsWith("%") ? (parseFloat(s) / 100) * of : parseFloat(s) || 0)
/** An angle, in radians. */
const angle = (s: string) => (s.endsWith("rad") ? parseFloat(s) : s.endsWith("turn") ? parseFloat(s) * 2 * Math.PI : ((parseFloat(s) || 0) * Math.PI) / 180)

/** The functions of a CSS transform the timeline puts on a picture (translate, rotate, scale and their one-axis forms,
 *  matrix) as one matrix about the box's centre, its percentages of a box `w` by `h`. Others count as none. */
export function transformMatrix(css: string, w: number, h: number): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  for (const [, fn, raw] of css.matchAll(/([a-zA-Z0-9]+)\(([^)]*)\)/g)) {
    const a = raw.split(/[\s,]+/).filter(Boolean)
    const n: Matrix | undefined =
      fn === "translate" ? [1, 0, 0, 1, length(a[0] ?? "0", w), length(a[1] ?? "0", h)]
      : fn === "translateX" ? [1, 0, 0, 1, length(a[0] ?? "0", w), 0]
      : fn === "translateY" ? [1, 0, 0, 1, 0, length(a[0] ?? "0", h)]
      : fn === "rotate" ? ((r) => [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0] as Matrix)(angle(a[0] ?? "0"))
      : fn === "scale" ? [Number(a[0] ?? 1), 0, 0, Number(a[1] ?? a[0] ?? 1), 0, 0]
      : fn === "scaleX" ? [Number(a[0] ?? 1), 0, 0, 1, 0, 0]
      : fn === "scaleY" ? [1, 0, 0, Number(a[0] ?? 1), 0, 0]
      : fn === "matrix" && a.length === 6 ? (a.map(Number) as Matrix)
      : undefined
    if (n && n.every(Number.isFinite)) m = times(m, n)
  }
  return m
}

/** An element's box as laid out, before its transform: its left and top in some space (the page's, its parent's) and
 *  its size. */
export interface Box {
  left: number
  top: number
  w: number
  h: number
}

/** A point given in the box's space as one on the element as laid out (px from its box's top left), its transform
 *  about the box's centre undone; none when the transform flattens it. */
export function boxPoint(point: { x: number; y: number }, box: Box, transform: string): { x: number; y: number } | undefined {
  const [a, b, c, d, e, f] = transformMatrix(transform, box.w, box.h)
  const det = a * d - b * c
  if (!det || !box.w || !box.h) return undefined
  const px = point.x - (box.left + box.w / 2) - e, py = point.y - (box.top + box.h / 2) - f
  return { x: (d * px - c * py) / det + box.w / 2, y: (-b * px + a * py) / det + box.h / 2 }
}

/** And back: a point on the element as laid out to where it is drawn, in the box's space. */
export function drawnPoint(local: { x: number; y: number }, box: Box, transform: string): { x: number; y: number } {
  const [a, b, c, d, e, f] = transformMatrix(transform, box.w, box.h)
  const lx = local.x - box.w / 2, ly = local.y - box.h / 2
  return { x: box.left + box.w / 2 + a * lx + c * ly + e, y: box.top + box.h / 2 + b * lx + d * ly + f }
}

/** Where a point lands on a picture, each a share of the picture's width and height from its top left (0 to 1), or
 *  none off it. `box` is the picture's element as laid out (before its transform), `transform` its CSS transform about
 *  the box's centre, `natural` the picture's own size, contained in the box (object-fit: contain). */
export function pictureShare(point: { x: number; y: number }, box: Box, transform: string, natural: { w: number; h: number }): { x: number; y: number } | undefined {
  const local = boxPoint(point, box, transform)
  if (!local || !natural.w || !natural.h) return undefined
  const { x: lx, y: ly } = local
  // on the picture contained in the box
  const k = Math.min(box.w / natural.w, box.h / natural.h)
  const pw = natural.w * k, ph = natural.h * k
  const x = (lx - (box.w - pw) / 2) / pw, y = (ly - (box.h - ph) / 2) / ph
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : undefined
}
