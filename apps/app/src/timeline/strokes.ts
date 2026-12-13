// A brushed cutout's strokes (raea docs/timeline.feature TL7m, CapCut's Custom cutout): brushed on the player's
// picture over what to keep, and with the eraser over what to take out, while a clip's brush is open. The row's panel
// opens it and sends the strokes (Brush.tsx), the player draws them and takes new ones (BrushOver.tsx), and the host
// follows what they pick out through the clip (host/matte.ts). A stroke's width and points are shares of the frame's
// width and of the frame, from its top left, as the host takes them.
import { useSyncExternalStore } from "react"

export interface Stroke {
  erase?: boolean
  size: number
  points: [number, number][]
}

/** A clip's brush, open: its clip, whether that is a project's file laid over the film, its strokes so far, and the
 *  brush in hand (the eraser or not, and its width). */
export interface Brushing {
  clip: string
  over: boolean
  strokes: Stroke[]
  erase: boolean
  size: number
}

/** The brush's widths, shares of the frame's width: the narrowest, the widest, and the one it starts with. */
export const BRUSH = { least: 0.005, most: 0.15, start: 0.03 }

let open: Brushing | undefined
const heard = new Set<() => void>()

/** The brush opened on a clip, changed, or put down (none). */
export function brush(next: Brushing | undefined) {
  if (next === open) return
  open = next
  for (const f of heard) f()
}

/** The open brush changed, if one is open. */
export const brushWith = (change: Partial<Brushing>) => open && brush({ ...open, ...change })

/** The open brush now, outside React. */
export const brushNow = () => open

/** The open brush, if any. */
export function useBrush(): Brushing | undefined {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => open,
    () => undefined,
  )
}

const r4 = (n: number) => Math.round(n * 10000) / 10000

/** A stroke's points with those that add nothing left out (Ramer-Douglas-Peucker within `tolerance` of the frame),
 *  rounded, and at most `most` (the host takes 400): the tolerance doubles until they fit. */
export function simplify(points: [number, number][], tolerance = 0.002, most = 400): [number, number][] {
  if (points.length <= 2) return points.map(([x, y]) => [r4(x), r4(y)])
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const spans: [number, number][] = [[0, points.length - 1]]
  while (spans.length) {
    const [a, b] = spans.pop()!
    const [ax, ay] = points[a], [bx, by] = points[b]
    const len = Math.hypot(bx - ax, by - ay)
    let far = -1, at = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i]
      const d = len ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len : Math.hypot(px - ax, py - ay)
      if (d > far) (far = d), (at = i)
    }
    if (far > tolerance) {
      keep[at] = 1
      spans.push([a, at], [at, b])
    }
  }
  const out = points.filter((_, i) => keep[i]).map(([x, y]) => [r4(x), r4(y)] as [number, number])
  return out.length > most ? simplify(points, tolerance * 2, most) : out
}

/** The strokes a clip was last cut out by (its props' brushStrokes, their JSON), or none. */
export function strokesOf(props: Record<string, unknown> | undefined): Stroke[] {
  if (typeof props?.brushStrokes !== "string" || !props.brushStrokes) return []
  try {
    const got = JSON.parse(props.brushStrokes) as unknown
    return Array.isArray(got) ? (got.filter((s) => s && typeof s.size === "number" && Array.isArray(s.points)) as Stroke[]) : []
  } catch {
    return []
  }
}

/** The strokes in words: how many over what to keep and how many over what to take out. */
export function strokesSaid(strokes: Stroke[]): string {
  const keep = strokes.filter((s) => !s.erase).length, erase = strokes.length - keep
  const n = (k: number) => (k === 1 ? "1 stroke" : `${k} strokes`)
  return erase ? `${n(keep)} over what to keep, ${n(erase)} over what to take out` : `${n(keep)} over what to keep`
}
