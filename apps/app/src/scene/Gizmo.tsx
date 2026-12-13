// Moving, rotating and scaling a picked part by hand (raea docs/scene-feed.feature SF4): handles drawn from where the
// part stands. A drag is read on a plane of the scene through the handle's axis (math.ts planeMap), so it is true
// metres from the scene's own camera as from a free one. While it is dragged the stage holds the part itself where
// the drag has it (stage.hold: nothing is written), and on release the new placement is written into the part's own
// JSX, in the form it is already written in (host/scene/place.ts).
//
// Where it stands comes from the stage (a pick's `placed`: its place in the world, in its parent, and its parent's
// matrix), so the handles stand on a part inside a group that moves or turns it, and a step in the world is written
// as the step in that group's space. Move and Rotate work along the world's axes; Scale along the part's own, since
// that is what its scale is. Only a channel written as numbers has handles: one the scene's code works out is
// changed through its props.
import { type PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import type { Placed, StageControl, Trs } from "@/preview/stage"
import { Tip } from "@/ui/primitives"
import type { Placement } from "./host"
import { add, AXES, conj, eulerOf, length, mul, type Plane, planeMap, type PlaneMap, type Px, qmulOf, quatOf, rotated, seen, toLocal, turnedInParent, type Vec3 } from "./math"
import { stir, useLocated } from "./useLocated"

export type GizmoMode = "move" | "turn" | "scale"

const COLOR = ["#f0616d", "#58c66b", "#5b9cf5"]
const NAME = ["x", "y", "z"]
/** the planes through the part's origin: xy, yz, xz (u, v as axis indexes) */
const PLANES: [number, number][] = [[0, 1], [1, 2], [0, 2]]
/** the planes that hold each axis, and the one each axis stands straight out of (with the turn's sign there) */
const HOLDS: [number, number][] = [[0, 2], [0, 1], [1, 2]]
const ACROSS: [number, 1 | -1][] = [[1, 1], [2, -1], [0, 1]]

export interface Change {
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3
}

/** What a part's placement lets a hand change: each channel's numbers to start from, or why not. */
export function handles(place: Placement | null): { position?: Vec3; rotation?: Vec3; scale?: Vec3; why?: string } {
  if (!place) return { why: "Its code isn't one element here: it is placed where it is drawn" }
  const ch = (c: Placement["position"], rest: Vec3) => (c.code ? undefined : (c.value ?? rest))
  const position = ch(place.position, [0, 0, 0])
  const rotation = ch(place.rotation, [0, 0, 0])
  const scale = ch(place.scale, [1, 1, 1])
  return { position, rotation, scale, ...(!position && !rotation && !scale ? { why: "It is placed by code: change it through its props" } : {}) }
}

/** A part's place when the stage doesn't say (an older one): its code's numbers, taken as the world's. */
export function placedOf(place: Placement): Placed {
  const can = handles(place)
  const trs: Trs = { translation: can.position ?? [0, 0, 0], rotation: quatOf(can.rotation ?? [0, 0, 0]), scale: can.scale ?? [1, 1, 1] }
  return { local: trs, world: trs, parent: null }
}

type On = { map: PlaneMap; along: 0 | 1 }

interface Drag {
  kind: "axis" | "slide" | "turn" | "scale" | "grow"
  axis: number
  map: PlaneMap
  /** which of the plane's coordinates runs along the handle's axis */
  along: 0 | 1
  from: [number, number]
  startPx: Px
  originPx: Px
}

/** What a drag has done so far: its words, the part's place in its parent now (what the stage holds it at), where
 *  its origin is in the world (the handles follow), and the change its release writes. */
interface Now {
  text: string
  held: Trs
  origin: Vec3
  change: Change
}

const snap = (v: number, step: number, on: boolean) => (on ? Math.round(v / step) * step : v)
const signed = (d: number) => `${d >= 0 ? "+" : "−"}${length(Math.abs(d))}`

export function Gizmo({
  stage,
  live,
  size,
  mode,
  place,
  placed,
  reach,
  onHold,
  onChange,
}: {
  stage: StageControl
  live: boolean
  size: [number, number]
  mode: GizmoMode
  /** where it stands as its code writes it: what a release changes */
  place: Placement
  /** where it stands as the stage draws it: what the handles are drawn from */
  placed: Placed
  /** how long the handles are, metres: a share of how far the part is from the camera */
  reach: number
  /** the part drawn at this place in its parent's space while it is dragged; null lets go of it */
  onHold: (to: Trs | null) => Promise<unknown> | void
  onChange: (c: Change) => void
}) {
  const [w, h] = size
  const can = handles(place)
  const [now, setNow] = useState<Now | null>(null)
  const origin = now?.origin ?? placed.world.translation
  const L = Math.max(1e-4, reach)
  // Scale's handles lie along the part's own axes; Move's and Rotate's along the world's
  const wq = placed.world.rotation
  const dirs = useMemo<Vec3[]>(() => (mode === "scale" ? AXES.map((a) => rotated(wq, a)) : AXES), [mode, wq[0], wq[1], wq[2], wq[3]]) // eslint-disable-line react-hooks/exhaustive-deps
  // the origin, a handle's length along each axis, and each plane's far corner: seven points, placed together
  const points = useMemo(() => [origin, ...dirs.map((a) => add(origin, mul(a, L))), ...PLANES.map(([u, v]) => add(origin, add(mul(dirs[u], L), mul(dirs[v], L))))], [origin[0], origin[1], origin[2], L, dirs]) // eslint-disable-line react-hooks/exhaustive-deps
  const at = useLocated(stage, live, [], points, 60)
  const maps = useMemo(() => {
    const p = at.points
    if (p.length < 7) return null
    return PLANES.map(([u, v], i): PlaneMap | null => {
      const plane: Plane = { origin, u: mul(dirs[u], L), v: mul(dirs[v], L) }
      return planeMap(plane, [p[0], p[1 + u], p[1 + v], p[4 + i]])
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at])
  const drag = useRef<Drag | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  // the latest hold goes to the stage as soon as the one before it has landed: never a queue of stale ones
  const queue = useRef<{ busy: boolean; next: Trs | null | undefined }>({ busy: false, next: undefined })
  const holdNow = useRef(onHold)
  holdNow.current = onHold
  const send = (to: Trs | null) => {
    const q = queue.current
    q.next = to
    if (q.busy) return
    q.busy = true
    const go = () => {
      const t = q.next
      q.next = undefined
      if (t === undefined) return void (q.busy = false)
      void Promise.resolve(holdNow.current(t)).then(go, go)
    }
    go()
  }
  // a part let go of when the handles go mid-drag (another part picked, the tool changed)
  useEffect(() => () => void (drag.current && holdNow.current(null)), [])

  const o = at.points[0]
  if (!o || !maps || (!can.position && !can.rotation && !can.scale)) return null
  const tip = (i: number) => at.points[1 + i]
  /** the better-seen of the planes holding axis i, with which of its coordinates runs along the axis */
  const planeFor = (i: number): On | null => {
    const got = HOLDS[i]
      .map((pi) => ({ map: maps[pi], along: (PLANES[pi][0] === i ? 0 : 1) as 0 | 1 }))
      .filter((x): x is On => !!x.map)
      .sort((a, b) => seen(b.map) - seen(a.map))
    return got[0] ?? null
  }
  // the handles are elements over the picture, and a drag is followed on the window: raea's window draws an inline
  // SVG as a picture (its shapes take no pointer) and holds no pointer capture
  const where = (e: { clientX: number; clientY: number }): Px => {
    const r = layer.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }
  const local = placed.local
  const from0 = placed.world.translation
  // The space a part's code counts in is its JSX parents' (a group that moves, turns or sizes what is in it), which
  // the stage may not have as entities: raea's groups are worked into each part's own place before the engine sees
  // them. So that space is read from the part itself: its turn in the world against the turn its code writes is its
  // parents' turn, and its size in the world against its code's is their size. A step in the world, undone by those,
  // is the step its code takes. (A part whose code works its rotation out has no such reading: the stage's parent.)
  const codeStep = (d: Vec3): Vec3 => {
    if (!can.rotation) return toLocal(placed.parent, d)
    const parents = qmulOf(placed.world.rotation, conj(quatOf(can.rotation)))
    const size = can.scale ?? ([1, 1, 1] as Vec3)
    const grown = placed.world.scale.map((v, i) => (Math.abs(size[i]) > 1e-9 ? Math.abs(v / size[i]) : 1))
    // the parents' size, as one number (a group sized unevenly and turned has no single answer; its mean is close)
    const k = (grown[0] + grown[1] + grown[2]) / 3 || 1
    return mul(rotated(conj(parents), d), 1 / k)
  }
  const read = (e: { clientX: number; clientY: number; shiftKey: boolean }): Now | null => {
    const g = drag.current
    if (!g) return null
    const p = where(e)
    const [a, b] = g.map.toPlane(p[0], p[1])
    const fine = e.shiftKey
    // a step in the world: held as a step in the stage's own parent space, written as a step in the space its code
    // counts in (`codeStep`)
    const moved = (d: Vec3, text: string): Now => ({ text, origin: add(from0, d), held: { ...local, translation: add(local.translation, toLocal(placed.parent, d)) }, change: { position: add(can.position!, codeStep(d)) } })
    if (g.kind === "axis" && can.position) {
      const d = snap(((g.along === 0 ? a : b) - g.from[g.along]) * L, 0.1, fine)
      return moved(mul(AXES[g.axis], d), `${NAME[g.axis]} ${signed(d)}`)
    }
    if (g.kind === "slide" && can.position) {
      // over the ground: the xz plane
      const dx = snap((a - g.from[0]) * L, 0.1, fine)
      const dz = snap((b - g.from[1]) * L, 0.1, fine)
      return moved([dx, 0, dz], `x ${signed(dx)} · z ${signed(dz)}`)
    }
    if (g.kind === "turn" && can.rotation) {
      let ang = ACROSS[g.axis][1] * (Math.atan2(b, a) - Math.atan2(g.from[1], g.from[0]))
      if (ang > Math.PI) ang -= 2 * Math.PI
      if (ang < -Math.PI) ang += 2 * Math.PI
      ang = snap(ang, Math.PI / 12, fine)
      // about the world's axis: held as the turn in the stage's parent space, written as the turn in its code's
      const q = turnedInParent(placed.world.rotation, local.rotation, g.axis, ang)
      const code = turnedInParent(placed.world.rotation, quatOf(can.rotation), g.axis, ang)
      return { text: `${NAME[g.axis]} ${Math.round((ang * 180) / Math.PI)}°`, origin: from0, held: { ...local, rotation: q }, change: { rotation: eulerOf(code) } }
    }
    if (g.kind === "scale" && can.scale) {
      const d0 = Math.hypot(g.startPx[0] - g.originPx[0], g.startPx[1] - g.originPx[1])
      const f = snap(Math.max(0.01, Math.hypot(p[0] - g.originPx[0], p[1] - g.originPx[1]) / Math.max(1, d0)), 0.1, fine)
      return { text: `× ${f.toFixed(2)}`, origin: from0, held: { ...local, scale: mul(local.scale, f) }, change: { scale: mul(can.scale, f) } }
    }
    if (g.kind === "grow" && can.scale) {
      const c0 = g.from[g.along]
      const f = snap(Math.max(0.01, Math.abs(c0) > 1e-6 ? (g.along === 0 ? a : b) / c0 : 1), 0.1, fine)
      const grown = (s: Vec3): Vec3 => s.map((v, i) => (i === g.axis ? v * f : v)) as Vec3
      return { text: `${NAME[g.axis]} × ${f.toFixed(2)}`, origin: from0, held: { ...local, scale: grown(local.scale) }, change: { scale: grown(can.scale) } }
    }
    return null
  }
  const start = (kind: Drag["kind"], axis: number, on: On | null) => (e: RPointerEvent<HTMLElement>) => {
    if (!on || e.button !== 0 || !layer.current) return
    e.stopPropagation()
    e.preventDefault()
    const p = where(e)
    drag.current = { kind, axis, map: on.map, along: on.along, from: on.map.toPlane(p[0], p[1]), startPx: p, originPx: o }
    const move = (ev: PointerEvent) => {
      const r = read(ev)
      if (!r) return
      stir()
      setNow(r)
      send(r.held)
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      const r = ev.type === "pointerup" ? read(ev) : null
      const q = where(ev)
      const moved = !!r && Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.5
      drag.current = null
      setNow(null)
      // written: the stage holds it where it was let go until it has opened the file again with it there
      if (r && moved) {
        send(r.held)
        onChange(r.change)
      } else send(null)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }
  /** the unit circle of the plane axis i stands out of, as it is drawn, and where its handle sits on it */
  const ring = (i: number) => {
    const m = maps[ACROSS[i][0]]
    if (!m) return null
    const pts = Array.from({ length: 49 }, (_, k) => m.toPx(Math.cos((k / 48) * 2 * Math.PI), Math.sin((k / 48) * 2 * Math.PI)))
    // an eighth of the way round, clear of the other rings' crossings
    return { d: pts.map((p, k) => `${k ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(""), grip: m.toPx(Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)), map: m }
  }
  const at2 = (p: Px) => ({ left: `${(p[0] / w) * 100}%`, top: `${(p[1] / h) * 100}%` })
  const grip = "pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none active:cursor-grabbing"
  const lines = (mode === "move" && can.position) || (mode === "scale" && can.scale)
  const any = maps[0] ?? maps[1] ?? maps[2]

  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 z-[4]" role="group" aria-label={`Handles at ${origin.map((n) => Math.round(n * 1000) / 1000).join(", ")}`} data-testid="scene-gizmo" data-mode={mode} data-dragging={now ? "" : undefined}>
      <svg className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {lines &&
          [0, 1, 2].map((i) => {
            const t = tip(i)
            return t && planeFor(i) ? <line key={i} x1={o[0]} y1={o[1]} x2={t[0]} y2={t[1]} stroke={COLOR[i]} strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null
          })}
        {mode === "turn" &&
          can.rotation &&
          [0, 1, 2].map((i) => {
            const r = ring(i)
            return r ? <path key={i} d={r.d} fill="none" stroke={COLOR[i]} strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null
          })}
      </svg>
      {mode === "move" && can.position && (
        <>
          {[0, 1, 2].map((i) => {
            const t = tip(i)
            const pf = planeFor(i)
            return t && pf ? (
              <Tip key={i} label={`Drag to move it along ${NAME[i]} · Shift snaps to 10 cm`} side="top">
                <span role="slider" aria-label={`Move along ${NAME[i]}`} aria-valuenow={can.position![i]} className={cn(grip, "size-3.5 rounded-full ring-2 ring-stage")} style={{ ...at2(t), background: COLOR[i] }} onPointerDown={start("axis", i, pf)} data-testid={`gizmo-move-${NAME[i]}`} />
              </Tip>
            ) : null
          })}
          <Tip label="Drag to slide it over the ground (x and z) · Shift snaps to 10 cm" side="top">
            <span role="slider" aria-label="Slide over the ground" aria-valuenow={0} className={cn(grip, "size-4 rounded-full border-2 border-white bg-stage")} style={at2(o)} onPointerDown={start("slide", 1, maps[2] ? { map: maps[2], along: 0 } : null)} data-testid="gizmo-slide" />
          </Tip>
        </>
      )}
      {mode === "turn" &&
        can.rotation &&
        [0, 1, 2].map((i) => {
          const r = ring(i)
          return r ? (
            <Tip key={i} label={`Drag to rotate it about ${NAME[i]} · Shift snaps to 15°`} side="top">
              <span role="slider" aria-label={`Rotate about ${NAME[i]}`} aria-valuenow={can.rotation![i]} className={cn(grip, "size-3.5 rounded-full ring-2 ring-stage")} style={{ ...at2(r.grip), background: COLOR[i] }} onPointerDown={start("turn", i, { map: r.map, along: 0 })} data-testid={`gizmo-turn-${NAME[i]}`} />
            </Tip>
          ) : null
        })}
      {mode === "scale" && can.scale && (
        <>
          {[0, 1, 2].map((i) => {
            const t = tip(i)
            const pf = planeFor(i)
            return t && pf ? (
              <Tip key={i} label={`Drag to size it along its own ${NAME[i]} · Shift snaps to tenths`} side="top">
                <span role="slider" aria-label={`Scale along ${NAME[i]}`} aria-valuenow={can.scale![i]} className={cn(grip, "size-3 rounded-[2px] ring-2 ring-stage")} style={{ ...at2(t), background: COLOR[i] }} onPointerDown={start("grow", i, pf)} data-testid={`gizmo-scale-${NAME[i]}`} />
              </Tip>
            ) : null
          })}
          <Tip label="Drag away from it to grow the whole part, toward it to shrink it" side="top">
            <span role="slider" aria-label="Scale the whole part" aria-valuenow={can.scale[0]} className={cn(grip, "size-4 rounded-[3px] border-2 border-white bg-stage")} style={at2(o)} onPointerDown={start("scale", 0, any ? { map: any, along: 0 } : null)} data-testid="gizmo-scale-all" />
          </Tip>
        </>
      )}
      {now && (
        <span className="tabular pointer-events-none absolute z-[6] -translate-x-1/2 rounded-md bg-overlay px-2 py-0.5 font-mono text-2xs whitespace-nowrap text-ink shadow-lg ring-1 ring-line-strong" style={{ left: `${(o[0] / w) * 100}%`, top: `calc(${(o[1] / h) * 100}% + 18px)` }} data-testid="gizmo-amount">
          {now.text}
        </span>
      )}
    </div>
  )
}
