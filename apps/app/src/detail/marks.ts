// A note's marks (raea docs/fingerprint.feature FP11a): what the person means by "this thing", drawn on the frame
// beside the note's pin. A mark is made from one stroke of the pointer; the pin is never one (FP0f).
import type { NoteMark } from "@/model/types"
export { bandLabel, hzAt, hzLabel, SOUND_TOP } from "@/model/sound"

export type MarkKind = NoteMark["kind"]
export type Point = [number, number]

/** The marks a note can carry, in the order the composer offers them, with what each says */
export const MARK_KINDS: { kind: MarkKind; label: string; tip: string }[] = [
  { kind: "mark", label: "Mark", tip: "Click the thing you mean" },
  { kind: "box", label: "Box", tip: "Drag a box around it" },
  { kind: "lasso", label: "Lasso", tip: "Draw around it" },
  { kind: "arrow", label: "Arrow", tip: "Drag from a thing to where it should go" },
  { kind: "strike", label: "Strike", tip: "Draw through what should go" },
]

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const round = (v: number) => Math.round(clamp(v) * 1000) / 1000
/** below this (of the frame), a drag is a click */
const STILL = 0.01
/** a drawn outline keeps at most this many points */
const MOST = 64

/** A stroke as a mark of `kind`, or null when it's too small to be one (a box with no area, an arrow going nowhere) */
export function markOf(kind: MarkKind, stroke: Point[], t?: number): NoteMark | null {
  if (!stroke.length) return null
  const pts = stroke.map(([x, y]): Point => [round(x), round(y)])
  const a = pts[0]
  const b = pts[pts.length - 1]
  const far = Math.max(...pts.map(([x, y]) => Math.hypot(x - a[0], y - a[1])))
  const at = t === undefined ? {} : { t }
  if (kind === "mark") return { kind, points: [b], ...at }
  if (far < STILL) return null
  if (kind === "box") return Math.abs(b[0] - a[0]) < STILL || Math.abs(b[1] - a[1]) < STILL ? null : { kind, points: [a, b], ...at }
  if (kind === "arrow") return { kind, points: [a, b], ...at }
  if (kind === "lasso" && pts.length < 3) return null
  return { kind, points: thin(pts), ...at }
}

/** Every k-th point, so a long outline stays small in the note; the last is kept */
export function thin(pts: Point[]): Point[] {
  if (pts.length <= MOST) return pts
  const k = Math.ceil(pts.length / MOST)
  const out = pts.filter((_, i) => i % k === 0)
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1])
  return out
}

/** Where a mark drawn before its note's pin puts the pin (the picture toolbar's Pen, Arrow and Box): an arrow's
 *  point, a box's top right corner, a line's end */
export function anchorOf(m: NoteMark): Point {
  if (m.kind === "box") {
    const [, y0, x1] = bounds(m)
    return [x1, y0]
  }
  return m.points[m.points.length - 1]
}

/** A mark's box: [x0, y0, x1, y1] */
export function bounds(m: NoteMark): [number, number, number, number] {
  const xs = m.points.map((p) => p[0])
  const ys = m.points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Whether (x, y) is inside a closed outline (even-odd) */
function inside(poly: Point[], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** The points a mark covers, to read the layers under it: a mark's point; a box's or a lasso's inside on a grid; an
 *  arrow's two ends (the thing, then the place); a strike's stroke */
export function samples(m: NoteMark, grid = 12): Point[] {
  if (m.kind === "mark" || m.kind === "arrow" || m.kind === "strike" || m.kind === "pen") return m.points
  const [x0, y0, x1, y1] = bounds(m)
  const out: Point[] = []
  for (let i = 0; i <= grid; i++)
    for (let j = 0; j <= grid; j++) {
      const p: Point = [x0 + ((x1 - x0) * i) / grid, y0 + ((y1 - y0) * j) / grid]
      if (m.kind === "box" || inside(m.points, p[0], p[1])) out.push(p)
    }
  return out
}

/** The render's layer keys under a mark, most covered first; an arrow's start (the thing it moves) leads */
export function layersUnder(m: NoteMark, keyAt: (x: number, y: number) => string | undefined): string[] {
  const count = new Map<string, number>()
  const pts = samples(m)
  pts.forEach(([x, y], i) => {
    const k = keyAt(x, y)
    if (k) count.set(k, (count.get(k) ?? 0) + (m.kind === "arrow" && i === 0 ? pts.length + 1 : 1))
  })
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

/** A mark as an SVG path in the frame's 0-1 box */
export function pathOf(m: NoteMark): string {
  const p = m.points
  if (m.kind === "box") {
    const [x0, y0, x1, y1] = bounds(m)
    return `M${x0} ${y0}H${x1}V${y1}H${x0}Z`
  }
  const line = p.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("")
  return m.kind === "lasso" ? `${line}Z` : line
}

// A box on the sound (FP11c): drawn on the timeline's spectrogram, its time in 0-1 of the whole piece and its pitch in
// 0-1 of the mel scale up to SOUND_TOP (host/spectrum.ts TOP), 0 the lowest.

/** below this much of the piece or of the pitch, a drag on the spectrogram is a click */
const THIN = 0.004

export interface SoundBox {
  /** seconds */
  from: number
  to: number
  /** pitch, 0-1 of the mel scale, low then high */
  band: [number, number]
}

/** A drag on the spectrogram from (t0, m0) to (t1, m1) as a box, or null when it's a click (no length or no height) */
export function soundBoxOf(t0: number, m0: number, t1: number, m1: number, duration: number): SoundBox | null {
  if (!duration || Math.abs(t1 - t0) / duration < THIN || Math.abs(m1 - m0) < THIN * 4) return null
  return { from: Math.max(0, Math.min(t0, t1)), to: Math.min(duration, Math.max(t0, t1)), band: [round(Math.min(m0, m1)), round(Math.max(m0, m1))] }
}

/** A sound box as a note's mark */
export function soundMark(b: SoundBox, duration: number): NoteMark {
  return { kind: "box", on: "sound", points: [[round(b.from / duration), b.band[0]], [round(b.to / duration), b.band[1]]] }
}

/** A note's box on the sound, back in seconds and pitch, when it has one */
export function soundBoxIn(marks: NoteMark[] | undefined, duration: number): SoundBox | undefined {
  const m = marks?.find((x) => x.on === "sound" && x.kind === "box" && x.points.length === 2)
  if (!m) return undefined
  const [[a, lo], [b, hi]] = m.points
  return { from: Math.min(a, b) * duration, to: Math.max(a, b) * duration, band: [Math.min(lo, hi), Math.max(lo, hi)] }
}

