// A render's layers in the player (docs/review.feature R2d): its table and, per frame, a quarter-size mask of the
// frontmost layer at each pixel, read through the host (host/layers.ts). Picking reads the mask under the pointer; an
// outline is the layer's own shape on the mask (a mesh's silhouette, not a box); a comment pinned to a layer follows
// the layer's middle as it moves.
import { useEffect, useMemo, useRef, useState } from "react"
import { hostUrl } from "@/host"

export interface LayerInfo {
  key: string
  kind: "mesh" | "element" | "text" | "image" | "video" | "group"
  name: string
  parent: number | null
  loc: string | null
  use: string[]
  index: number | null
  frames: [number, number]
  src?: string
}

export interface LayersHeader {
  version: number
  fps: number
  frames: number
  /** a render of chosen moments (--at): the frame each mask is, in order; a video's masks run from frame 0 */
  at?: number[]
  width: number
  height: number
  mask: { w: number; h: number; scale: number }
  layers: LayerInfo[]
}

/** A frame's mask: per pixel, 0 for none or 1 + the layer's index. */
export interface Mask {
  w: number
  h: number
  px: Uint16Array
}

async function ask<T>(b: object): Promise<T> {
  const r = await fetch(hostUrl("/host/layers"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
  if (!r.ok) throw new Error(`layers: ${r.status}`)
  return (await r.json()) as T
}

/** Flat runs (value, count…) to a mask. */
export function decode(runs: number[], w: number, h: number): Mask {
  const px = new Uint16Array(w * h)
  let i = 0
  for (let k = 0; k + 1 < runs.length && i < px.length; k += 2) {
    const [v, n] = [runs[k], runs[k + 1]]
    if (v) px.fill(v, i, Math.min(px.length, i + n))
    i += n
  }
  return { w, h, px }
}

/** The mask value under a point of the picture (fractions of its width and height). */
export function valueAt(m: Mask, x: number, y: number): number {
  const mx = Math.min(m.w - 1, Math.max(0, Math.floor(x * m.w)))
  const my = Math.min(m.h - 1, Math.max(0, Math.floor(y * m.h)))
  return m.px[my * m.w + mx]
}

/** Text is drawn glyph-exact on the mask, so a pointer between two letters is over what's behind them. Picking takes
 *  a text layer within this many mask pixels of the pointer over anything else (a quarter-size mask: 8 frame px). */
export const TEXT_REACH = 2

/** The layer to pick at a point (fractions of the picture): a text layer within TEXT_REACH mask pixels (a circle), the
 *  nearest, else what's under it; undefined over nothing. */
export function pickAt(m: Mask, layers: LayerInfo[], x: number, y: number): number | undefined {
  const mx = Math.min(m.w - 1, Math.max(0, Math.floor(x * m.w)))
  const my = Math.min(m.h - 1, Math.max(0, Math.floor(y * m.h)))
  const under = m.px[my * m.w + mx]
  if (under && layers[under - 1]?.kind === "text") return under - 1
  let best: [number, number] | null = null
  for (let dy = -TEXT_REACH; dy <= TEXT_REACH; dy++)
    for (let dx = -TEXT_REACH; dx <= TEXT_REACH; dx++) {
      const [px, py] = [mx + dx, my + dy]
      if (px < 0 || py < 0 || px >= m.w || py >= m.h) continue
      const v = m.px[py * m.w + px]
      const d = dx * dx + dy * dy
      if (d <= TEXT_REACH * TEXT_REACH && v && layers[v - 1]?.kind === "text" && (!best || d < best[1])) best = [v - 1, d]
    }
  return best ? best[0] : under ? under - 1 : undefined
}

/** The mask values a layer covers: its own and, for a group, every layer under it. */
export function valuesOf(layers: LayerInfo[], index: number): Set<number> {
  const out = new Set<number>([index + 1])
  // the table lists parents before or after children: walk each layer up until it meets `index`
  layers.forEach((_, i) => {
    for (let at: number | null = i, n = 0; at !== null && n < 64; at = layers[at].parent, n++) {
      if (at === index) {
        out.add(i + 1)
        break
      }
    }
  })
  return out
}

/** The edges between the layer's pixels and the rest, as an SVG path in mask pixels: its exact shape on the mask. */
export function outlinePath(m: Mask, values: Set<number>): string {
  const { w, h, px } = m
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && values.has(px[y * w + x])
  const d: string[] = []
  // horizontal edges: along each row line y, where the pixel above and the pixel below differ
  for (let y = 0; y <= h; y++) {
    let start = -1
    for (let x = 0; x <= w; x++) {
      const edge = x < w && on(x, y - 1) !== on(x, y)
      if (edge && start < 0) start = x
      if (!edge && start >= 0) {
        d.push(`M${start} ${y}H${x}`)
        start = -1
      }
    }
  }
  // vertical edges: along each column line x, where the pixel left and the pixel right differ
  for (let x = 0; x <= w; x++) {
    let start = -1
    for (let y = 0; y <= h; y++) {
      const edge = y < h && on(x - 1, y) !== on(x, y)
      if (edge && start < 0) start = y
      if (!edge && start >= 0) {
        d.push(`M${x} ${start}V${y}`)
        start = -1
      }
    }
  }
  return d.join("")
}

/** Where a layer is in a frame: its middle and box as fractions of the picture, or null when it isn't drawn there. */
export function placeOf(m: Mask, values: Set<number>): { cx: number; cy: number; box: [number, number, number, number] } | null {
  let [n, sx, sy, x0, y0, x1, y1] = [0, 0, 0, Infinity, Infinity, -1, -1]
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      if (!values.has(m.px[y * m.w + x])) continue
      n++
      sx += x
      sy += y
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
  if (!n) return null
  return { cx: (sx / n + 0.5) / m.w, cy: (sy / n + 0.5) / m.h, box: [x0 / m.w, y0 / m.h, (x1 - x0 + 1) / m.w, (y1 - y0 + 1) / m.h] }
}

/** A layer's outline and place in a frame: its own shape on the mask, or for text its box, a mask pixel out (glyph
 *  edges would outline every letter). */
export function shapeOf(m: Mask, layers: LayerInfo[], index: number): { d: string; at: ReturnType<typeof placeOf> } {
  const values = valuesOf(layers, index)
  const at = placeOf(m, values)
  if (layers[index]?.kind !== "text" || !at) return { d: outlinePath(m, values), at }
  const [x, y, w, h] = at.box
  const x0 = Math.max(0, Math.round(x * m.w) - 1)
  const y0 = Math.max(0, Math.round(y * m.h) - 1)
  const x1 = Math.min(m.w, Math.round((x + w) * m.w) + 1)
  const y1 = Math.min(m.h, Math.round((y + h) * m.h) + 1)
  return { d: `M${x0} ${y0}H${x1}V${y1}H${x0}Z`, at: { ...at, box: [x0 / m.w, y0 / m.h, (x1 - x0) / m.w, (y1 - y0) / m.h] } }
}

/** The path from the frame's root to a layer, outermost first (each step can be picked). */
export function lineageOf(layers: LayerInfo[], index: number): number[] {
  const out: number[] = []
  for (let at: number | null = index, n = 0; at !== null && n < 64; at = layers[at].parent, n++) out.unshift(at)
  return out
}

/** The frame a moment falls in. */
export function frameAt(h: LayersHeader, t: number): number {
  const f = Math.floor(t * h.fps + 1e-6)
  if (!h.at?.length) return Math.max(0, Math.min(h.frames - 1, f))
  // chosen moments: the last one at or before the moment (the first, before them all)
  let i = 0
  while (i + 1 < h.at.length && i + 1 < h.frames && h.at[i + 1] <= f) i++
  return i
}

/** A render's layers: undefined while asking, null when it has none (or the host can't say). */
export function useLayersHeader(media: string | undefined): LayersHeader | null | undefined {
  const [h, setH] = useState<LayersHeader | null | undefined>(undefined)
  useEffect(() => {
    if (!media) return setH(null)
    let live = true
    setH(undefined)
    ask<{ header?: LayersHeader | null }>({ media })
      .then((r) => live && setH(r.header ?? null))
      .catch(() => live && setH(null))
    return () => {
      live = false
    }
  }, [media])
  return h
}

/** The mask of the frame at `t`, while `on`: fetched with the next few frames, so playing doesn't wait on each. */
export function useMask(media: string | undefined, h: LayersHeader | null | undefined, t: number, on: boolean): Mask | undefined {
  const cache = useRef(new Map<number, Mask>())
  const asked = useRef(new Set<number>())
  const [, bump] = useState(0)
  useEffect(() => {
    cache.current.clear()
    asked.current.clear()
  }, [media])
  const f = h ? frameAt(h, t) : -1
  useEffect(() => {
    if (!on || !h || !media || f < 0 || cache.current.has(f) || asked.current.has(f)) return
    const frames = Array.from({ length: 8 }, (_, k) => f + k).filter((x) => x < h.frames && !cache.current.has(x) && !asked.current.has(x))
    frames.forEach((x) => asked.current.add(x))
    ask<{ runs?: Record<number, number[]> }>({ media, frames })
      .then((r) => {
        for (const [k, runs] of Object.entries(r.runs ?? {})) cache.current.set(Number(k), decode(runs, h.mask.w, h.mask.h))
        // keep the last few hundred frames: a long film's masks aren't all held at once
        while (cache.current.size > 300) cache.current.delete(cache.current.keys().next().value!)
        bump((n) => n + 1)
      })
      .catch(() => frames.forEach((x) => asked.current.delete(x)))
  }, [on, h, media, f])
  return f >= 0 ? cache.current.get(f) : undefined
}

/** Memoized outline and place of a set of layers on a mask. */
export function useShape(m: Mask | undefined, values: Set<number> | undefined) {
  return useMemo(() => (m && values ? { d: outlinePath(m, values), at: placeOf(m, values) } : undefined), [m, values])
}
