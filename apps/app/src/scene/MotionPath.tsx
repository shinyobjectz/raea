// A picked part's declared motion drawn in the scene (raea docs/scene-feed.feature SF7): the keys of its x, y and z
// tracks are points in the scene's space, the path runs through them, and each is moved as a spline's point is: a
// drag slides it over the ground under it, with Shift straight up and down, and the release writes that frame's
// values into the part's `animate` (host/scene/motion.ts). A click on a key goes to its frame.
import { type PointerEvent as RPointerEvent, useMemo, useRef, useState } from "react"
import type { StageControl } from "@/preview/stage"
import { Tip } from "@/ui/primitives"
import type { Axis, Motion } from "./host"
import { AXES, keyPoints, length, mul, onPlane, type Plane, planeMap, type PlaneMap, type Px, travelled, type Vec3 } from "./math"
import { useLocated } from "./useLocated"

interface Drag {
  frame: number
  from: Vec3
  startPx: Px
  /** the ground under the key, and the upright plane best seen through it; null until the stage has placed them */
  ground: PlaneMap | null
  upright: PlaneMap | null
  uprightAxis: 0 | 2
  moved: boolean
}

export function MotionPath({
  stage,
  live,
  size,
  motion,
  rest,
  reach,
  frame,
  onSeek,
  onKey,
}: {
  stage: StageControl
  live: boolean
  size: [number, number]
  motion: Motion
  /** where the part stands on the axes no track moves */
  rest: Vec3
  reach: number
  /** the frame shown: its key is the one lit */
  frame: number
  onSeek: (frame: number) => void
  onKey: (frame: number, to: Partial<Record<Axis, number>>) => void
}) {
  const [w, h] = size
  const tracks = useMemo(() => ({ x: motion.tracks.x?.keys, y: motion.tracks.y?.keys, z: motion.tracks.z?.keys }), [motion])
  const keys = useMemo(() => keyPoints(tracks, rest), [tracks, rest])
  const [moving, setMoving] = useState<{ frame: number; point: Vec3 } | null>(null)
  const shown = keys.map((k) => (moving && moving.frame === k.frame ? moving : k))
  // the path as the tracks travel it (each axis on its own curve), with the key being dragged where it is held
  const path = useMemo(() => {
    const held = (a: "x" | "y" | "z", i: number) => {
      const t = motion.tracks[a]
      return t && moving ? { ...t, keys: t.keys.map(([f, v]): [number, number] => (f === moving.frame ? [f, moving.point[i]] : [f, v])) } : t
    }
    return travelled({ x: held("x", 0), y: held("y", 1), z: held("z", 2) }, rest)
  }, [motion, moving, rest])
  const at = useLocated(stage, live, [], [...shown.map((k) => k.point), ...path], 80)
  const drag = useRef<Drag | null>(null)
  const L = Math.max(1e-4, reach)

  const layer = useRef<HTMLDivElement>(null)
  const where = (e: { clientX: number; clientY: number }): Px => {
    const r = layer.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }
  // a key is an element over the picture and its drag is followed on the window (as the gizmo's handles are)
  const down = (k: { frame: number; point: Vec3 }) => (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !layer.current) return
    e.stopPropagation()
    e.preventDefault()
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      if (ev.type === "pointerup") up(ev)
      else {
        drag.current = null
        setMoving(null)
      }
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    const g: Drag = { frame: k.frame, from: k.point, startPx: where(e), ground: null, upright: null, uprightAxis: 0, moved: false }
    drag.current = g
    // the ground under the key (x, z) and the two upright planes through it (x, y and z, y), placed once
    const ground: Plane = { origin: k.point, u: mul(AXES[0], L), v: mul(AXES[2], L) }
    const ups: Plane[] = [{ origin: k.point, u: mul(AXES[0], L), v: mul(AXES[1], L) }, { origin: k.point, u: mul(AXES[2], L), v: mul(AXES[1], L) }]
    const corner = (p: Plane) => [p.origin, onPlane(p, 1, 0), onPlane(p, 0, 1), onPlane(p, 1, 1)]
    void stage.locate([], [ground, ...ups].flatMap(corner)).then((l) => {
      if (!l || drag.current !== g) return
      const pts = l.points as (Px | null)[]
      g.ground = planeMap(ground, pts.slice(0, 4))
      const [a, b] = [planeMap(ups[0], pts.slice(4, 8)), planeMap(ups[1], pts.slice(8, 12))]
      const area = (m: PlaneMap | null) => (m ? Math.abs((m.toPx(1, 0)[0] - m.toPx(0, 0)[0]) * (m.toPx(0, 1)[1] - m.toPx(0, 0)[1]) - (m.toPx(1, 0)[1] - m.toPx(0, 0)[1]) * (m.toPx(0, 1)[0] - m.toPx(0, 0)[0])) : 0)
      g.upright = area(a) >= area(b) ? a : b
      g.uprightAxis = area(a) >= area(b) ? 0 : 2
    })
  }
  const read = (e: { clientX: number; clientY: number; shiftKey: boolean }): Vec3 | null => {
    const g = drag.current
    if (!g) return null
    const p = where(e)
    if (Math.hypot(p[0] - g.startPx[0], p[1] - g.startPx[1]) > 3) g.moved = true
    if (!g.moved) return null
    if (e.shiftKey && g.upright) {
      const [, b0] = g.upright.toPlane(g.startPx[0], g.startPx[1])
      const [, b] = g.upright.toPlane(p[0], p[1])
      return [g.from[0], g.from[1] + (b - b0) * L, g.from[2]]
    }
    if (!g.ground) return null
    const [a0, b0] = g.ground.toPlane(g.startPx[0], g.startPx[1])
    const [a, b] = g.ground.toPlane(p[0], p[1])
    return [g.from[0] + (a - a0) * L, g.from[1], g.from[2] + (b - b0) * L]
  }
  const move = (e: PointerEvent) => {
    const to = read(e)
    if (to && drag.current) setMoving({ frame: drag.current.frame, point: to })
  }
  const up = (e: PointerEvent) => {
    const g = drag.current
    const to = read(e)
    drag.current = null
    setMoving(null)
    if (!g) return
    if (!g.moved || !to) return onSeek(g.frame)
    // only the axes its tracks move, and only those that changed
    const out: Partial<Record<Axis, number>> = {}
    ;(["x", "y", "z"] as Axis[]).forEach((a, i) => {
      if (motion.tracks[a] && Math.abs(to[i] - g.from[i]) > 1e-5) out[a] = to[i]
    })
    if (Object.keys(out).length) onKey(g.frame, out)
  }

  const pts = at.points.slice(0, shown.length)
  const line = at.points.slice(shown.length).filter((p): p is Px => !!p)
  if (!pts.some(Boolean)) return null
  const d = line.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("")
  const moved = moving && keys.find((k) => k.frame === moving.frame)
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 z-[3]" data-testid="scene-motion" data-keys={keys.length}>
      <svg className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {line.length > 1 && <path d={d} fill="none" stroke="#7c8cff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeOpacity={0.9} />}
      </svg>
      {shown.map((k, i) => {
        const p = pts[i]
        if (!p) return null
        const on = k.frame === frame
        return (
          <Tip key={k.frame} label={`Frame ${k.frame}: drag to slide this key over the ground, Shift-drag for up and down; a click goes to its frame`} side="top">
          <span role="slider" aria-label={`The key at frame ${k.frame}`} aria-valuenow={k.frame} className="pointer-events-auto absolute grid size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center active:cursor-grabbing" style={{ left: `${(p[0] / w) * 100}%`, top: `${(p[1] / h) * 100}%` }} onPointerDown={down(k)} data-testid={`motion-key-${k.frame}`} data-on={on}>
            <span className="size-2.5 rotate-45 border-[1.5px]" style={{ borderColor: "#7c8cff", background: on ? "#7c8cff" : "#0b0c10" }} />
            <span className="tabular pointer-events-none absolute bottom-full left-full rounded-sm bg-overlay/90 px-1 font-mono text-[10px] leading-4 text-ink-2">{k.frame}</span>
          </span>
          </Tip>
        )
      })}
      {moving && moved && (() => {
        const i = keys.indexOf(moved)
        const p = pts[i]
        if (!p) return null
        const dd = [moving.point[0] - moved.point[0], moving.point[1] - moved.point[1], moving.point[2] - moved.point[2]]
        const text = (["x", "y", "z"] as const).flatMap((a, k) => (Math.abs(dd[k]) > 1e-4 ? [`${a} ${dd[k] >= 0 ? "+" : "−"}${length(Math.abs(dd[k]))}`] : [])).join(" · ")
        return (
          <span className="tabular pointer-events-none absolute z-[6] -translate-x-1/2 rounded-md bg-overlay px-2 py-0.5 font-mono text-2xs whitespace-nowrap text-ink shadow-lg ring-1 ring-line-strong" style={{ left: `${(p[0] / w) * 100}%`, top: `calc(${(p[1] / h) * 100}% + 16px)` }} data-testid="motion-amount">
            frame {moving.frame}{text ? ` · ${text}` : ""}
          </span>
        )
      })()}
    </div>
  )
}
