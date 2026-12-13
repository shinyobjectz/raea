// An agent's labels on a 3D scene's parts and points (raea docs/callouts.feature CO4c): the scene is the whole stage,
// so its tags stand at the stage's sides, over the scene's edges, and each one's armature reaches in to its part as
// the stage draws it now, following the camera and the scene's time (useLocated). A part not drawn now is listed in
// the corner instead (CO1b).
import { useEffect, useMemo, useRef, useState } from "react"
import type { Label } from "@/model/labels"
import type { SceneItem } from "@/model/types"
import type { StageControl } from "@/preview/stage"
import { Callouts, DOCK } from "@/detail/blocks/Callouts"
import { gutter } from "@/detail/callouts"
import { useLocated } from "./useLocated"
import type { Vec3 } from "./math"

type Box = [number, number, number, number]

/** The labels on this entry of a scene: on a part or a point of its space, the entry's own or the first's */
export const sceneLabels = (item: SceneItem, entry: string): Label[] => (item.labels ?? []).filter((l) => (l.part || l.space) && (l.entry ?? item.entries[0]?.id) === entry)

export function SceneLabels({ item, entry, stage, live, size }: { item: SceneItem; entry: string; stage: Pick<StageControl, "locate">; live: boolean; size: [number, number] }) {
  const labels = useMemo(() => sceneLabels(item, entry), [item, entry])
  const keys = useMemo(() => labels.filter((l) => l.part).map((l) => l.part!), [labels])
  const points = useMemo(() => labels.filter((l) => !l.part && l.space).map((l) => l.space as Vec3), [labels])
  const located = useLocated(stage, live && labels.length > 0, keys, points)
  const root = useRef<HTMLDivElement | null>(null)
  // the surface as it's drawn (the stage renders at its own size, `size`, scaled to fit)
  const [shown, setShown] = useState<[number, number] | null>(null)
  const [hoverAt, setHoverAt] = useState<[number, number] | null>(null)
  useEffect(() => {
    const el = root.current?.parentElement
    if (!el) return
    const read = () => {
      const r = el.getBoundingClientRect()
      if (r.width && r.height) setShown((o) => (o && o[0] === r.width && o[1] === r.height ? o : [r.width, r.height]))
    }
    read()
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read)
    ro?.observe(el)
    let f = 0
    let last: PointerEvent | null = null
    const move = (e: PointerEvent) => {
      last = e
      f ||= requestAnimationFrame(() => {
        f = 0
        const r = el.getBoundingClientRect()
        if (last) setHoverAt([last.clientX - r.left, last.clientY - r.top])
      })
    }
    const leave = () => setHoverAt(null)
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerleave", leave)
    return () => {
      ro?.disconnect()
      cancelAnimationFrame(f)
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerleave", leave)
    }
  }, [labels.length > 0])
  if (!labels.length) return null
  const [W, H] = shown ?? [0, 0]
  const sx = W / (size[0] || 1)
  const sy = H / (size[1] || 1)
  // each label's place as drawn now: a part's box, or a point, in the surface's pixels (none until located)
  let k = 0
  let p = 0
  const places: (Box | null)[] = labels.map((l) => {
    if (l.part) {
      const b = located.parts[k++]
      return b ? [b[0] * sx, b[1] * sy, (b[0] + b[2]) * sx, (b[1] + b[3]) * sy] : null
    }
    const q = located.points[p++]
    return q ? [q[0] * sx, q[1] * sy, q[0] * sx, q[1] * sy] : null
  })
  // the scene is the whole stage: the tags stand in bands at its sides, the left one past the tools' dock
  const g = gutter(W)
  const band = { x: DOCK + g, y: 0, w: Math.max(0, W - 2 * g - DOCK), h: H }
  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-[6]" data-testid="scene-labels" data-located={located.parts.some(Boolean) || located.points.some(Boolean) || undefined}>
      {shown && <Callouts labels={labels} pic={band} w={W} h={H} places={places} hoverAt={hoverAt} inset={{ left: DOCK, right: 0 }} />}
    </div>
  )
}
