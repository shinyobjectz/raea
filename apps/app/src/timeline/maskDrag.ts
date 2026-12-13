// A mask's handles on the picture (raea docs/timeline.feature TL7i), as CapCut draws them over the preview: the shape
// dragged to move it, an edge's handle for its width or height, a corner's for both at once, a turn handle under it,
// a feather handle over it that runs out as the edge softens, and a rectangle's corner rounding along its top edge.
// The mask panel says which mask is open (editMask), the player draws its handles (MaskOver), and a drag is the
// panel's edit, keyed where its numbers are keyed. Points here are on the clip's element as laid out, in px.
import { useSyncExternalStore } from "react"
import type { Mask, MaskKind } from "./sdk"

/** What a handle changes: move (the shape itself), w, h, corner (both, in proportion), rotate, feather, round. */
export type MaskHandle = "move" | "w" | "h" | "corner" | "rotate" | "feather" | "round"

/** The handles a mask's shape has, in the order they're drawn. */
export function handlesOf(kind: MaskKind): MaskHandle[] {
  if (kind === "line") return ["move", "rotate", "feather"]
  if (kind === "mirror") return ["move", "h", "rotate", "feather"]
  return ["move", "w", "h", "corner", "rotate", "feather", ...(kind === "rect" ? (["round"] as const) : [])]
}

/** px between the shape's edge and its turn and feather handles */
export const GAP = 24
/** px the feather handle runs out from none to all */
export const FEATHER_RUN = 80

const r5 = (n: number) => Math.round(n * 100000) / 100000
const r2 = (n: number) => Math.round(n * 100) / 100
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/** Half the shape's height from its centre to the edge its turn and feather handles stand off (a line has none). */
const halfH = (m: Required<Mask>, bh: number) => (m.kind === "line" ? 0 : (m.h * bh) / 2)

/** Where a handle is on the element (px), for a mask on a box `bw` by `bh`. */
export function handleAt(m: Required<Mask>, h: MaskHandle, bw: number, bh: number): { x: number; y: number } {
  const W = m.w * bw, H = m.h * bh, half = halfH(m, bh)
  const [u, v] = {
    move: [0, 0],
    w: [W / 2, 0],
    h: [0, half],
    corner: [W / 2, H / 2],
    rotate: [0, half + GAP],
    feather: [0, -(half + GAP + m.feather * FEATHER_RUN)],
    round: [-W / 2 + (m.round * Math.min(W, H)) / 2, -H / 2],
  }[h]
  const t = (m.rotate * Math.PI) / 180
  return { x: m.x * bw + u * Math.cos(t) - v * Math.sin(t), y: m.y * bh + u * Math.sin(t) + v * Math.cos(t) }
}

/** The mask's numbers after a handle is dragged from `from` to `to` (on the element, px), from the mask as it was when
 *  the drag began: only what that handle changes. */
export function dragMask(m: Required<Mask>, h: MaskHandle, from: { x: number; y: number }, to: { x: number; y: number }, bw: number, bh: number): Partial<Mask> {
  const cx = m.x * bw, cy = m.y * bh, W = m.w * bw, H = m.h * bh
  const t = (m.rotate * Math.PI) / 180
  // the point in the mask's own frame: from its centre, its turn undone
  const dx = to.x - cx, dy = to.y - cy
  const u = dx * Math.cos(t) + dy * Math.sin(t), v = -dx * Math.sin(t) + dy * Math.cos(t)
  switch (h) {
    case "move":
      return { x: r5(m.x + (to.x - from.x) / bw), y: r5(m.y + (to.y - from.y) / bh) }
    case "w":
      return { w: r5((2 * Math.abs(u)) / bw) }
    case "h":
      return { h: r5((2 * Math.abs(v)) / bh) }
    case "corner": {
      // in proportion: how far the corner is now against how far it was
      const was = Math.hypot(W / 2, H / 2)
      const k = was ? Math.hypot(u, v) / was : 1
      return { w: r5(m.w * k), h: r5(m.h * k) }
    }
    case "rotate": {
      const turned = Math.atan2(to.y - cy, to.x - cx) - Math.atan2(from.y - cy, from.x - cx)
      let deg = m.rotate + (turned * 180) / Math.PI
      deg = ((((deg + 180) % 360) + 360) % 360) - 180
      return { rotate: Math.round(deg * 10) / 10 }
    }
    case "feather":
      return { feather: r2(clamp01((-v - halfH(m, bh) - GAP) / FEATHER_RUN)) }
    case "round":
      return { round: r2(clamp01((u + W / 2) / (Math.min(W, H) / 2 || 1))) }
  }
}

/** The mask open in the panel, for the player to draw its handles: its clip, whether that clip is a file over the
 *  film, its numbers at the playhead, and the edit a drag makes (shown as it moves, made when let go). */
export interface MaskEdit {
  /** the clip's id */
  clip: string
  /** it is a project's file laid over the film, not the film's */
  over: boolean
  /** its numbers where the playhead is */
  mask: Required<Mask>
  /** a drag's change: shown while `done` is false, made once when it is true */
  put: (next: Partial<Mask>, done: boolean) => void
}

let editing: MaskEdit | undefined
const heard = new Set<() => void>()

/** The mask whose handles the player draws, or none. */
export function editMask(e: MaskEdit | undefined) {
  if (e === editing) return
  editing = e
  for (const f of heard) f()
}

/** The mask open now, if any. */
export function useMaskEdit(): MaskEdit | undefined {
  return useSyncExternalStore(
    (f) => (heard.add(f), () => void heard.delete(f)),
    () => editing,
    () => undefined,
  )
}
