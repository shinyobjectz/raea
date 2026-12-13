// One entry of a scene item, looked at from inside (raea docs/scene-feed.feature SF2-SF7): the engine's stage plays
// the scene live and this draws over it. The pointer at rest looks around (a drag turns the view, Shift-drag slides
// it, the wheel moves in and out, the arrow keys walk) and a click picks the part under it; Comment pins a note to a
// point of a surface (a drag makes it a region); Draw lays a primitive out on a surface, written into the scene's
// file; Path draws a line through the scene as a note. A picked part shows its details, its handles when it is
// placed by numbers, and its motion's keys when it declares any. In a browser there is no stage: the still stands.
import { type PointerEvent as RPointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import type { Pin, SceneEntry, SceneItem } from "@/model/types"
import { HostImg } from "@/preview/HostImg"
import { type Picked, useStage } from "@/preview/stage"
import type { Timing } from "@/timeline/sceneSeq"
import { useDetail } from "@/detail/context"
import { useStore } from "@/store"
import { Details } from "./Details"
import { type Change, Gizmo, type GizmoMode, handles, placedOf } from "./Gizmo"
import { type Code, type Finding, type Opened, posterUrl, scene, type Shape, shifted, type Value } from "./host"
import { add, AXES, between, dollied, framed, keyPoints, length, metresPerPx, mul, type Orbit, type Plane, planeMap, type PlaneMap, type Px, slid, turned, type Vec3, walked } from "./math"
import { MotionPath } from "./MotionPath"
import { Pins } from "./Pins"
import { SceneLabels } from "./SceneLabels"
import { sized } from "./quality"
import { stir, useLocated } from "./useLocated"

const nameOf = (p: Picked) => p.name || (typeof p.props?.name === "string" ? p.props.name : "") || p.text?.slice(0, 32) || p.owner.split(" ")[0] || p.kind
const which = (p: Picked | null) => (p ? (p.key ?? p.entity_key ?? `#${p.id}`) : "")

/** What the inspector tells the view around it: the clock, and how to drive it. */
export interface SceneClock {
  timed: boolean
  fps: number
  frames: number
  frame: number
  playing: boolean
  live: boolean
  play: (on: boolean) => void
  seek: (frame: number) => void
  /** what a hand can change of the picked part (its handles' modes); null with nothing placed picked */
  handles: { move: boolean; turn: boolean; scale: boolean } | null
  /** counts the changes written into the scene's code from here: its film is made again after one */
  rev: number
  /** the view is off the scene's own camera */
  moved: boolean
}

/** What a plain drag of the pointer does to the view. */
export type Nav = "orbit" | "pan" | "zoom"

export interface InspectorHandle {
  /** the view a comment was written from: its orbit, or the scene's own camera when it had none */
  lookAt: (view: Orbit | undefined) => void
  /** onto the picked part; with none, onto the whole scene */
  frame: () => void
  /** back to the scene's own camera */
  home: () => void
  check: () => void
  /** the scene's file was written from outside the inspector (the timeline's edit): the stage opens it again on the
   *  frame it was on */
  wrote: () => void
  /** sequences of the scene retimed on the stage at once, by name, over what its file says until the stage has opened
   *  the file written with them (a timeline's edit, TL13a); null drops them all */
  retime: (by: Record<string, Timing> | null) => void
}

interface DrawGhost {
  base: Vec3
  size: Vec3
}

export function Inspector({
  item,
  entry,
  shape,
  mode,
  scale,
  nav,
  wire,
  onClock,
  handle,
  status,
  over,
}: {
  /** drawn over the stage's picture, under the picks and pins: the scene's kept frames while they play */
  over?: ReactNode
  item: SceneItem
  entry: SceneEntry
  /** the primitive Draw lays out */
  shape: Shape
  /** what a drag of the picked part's handles changes */
  mode: GizmoMode
  /** how big the stage draws it: 1, a half or a quarter of its own size (quality.ts) */
  scale: number
  /** what a plain drag does to the view */
  nav: Nav
  /** every mesh drawn as its edges over its shading */
  wire: boolean
  onClock: (c: SceneClock) => void
  handle: { current: InspectorHandle | null }
  /** a line over the toolbar: what a tool is doing, what a write said */
  status: (s: ReactNode | null) => void
}) {
  const { tool, setTool, setDraft, setSelected, selected } = useDetail()
  const { updateItem } = useStore()
  // a change made by hand, kept on the item for its agent's next round (model/types.ts byHand): the newest line a thing
  const byHand = useCallback(
    (id: string, line: string | null) =>
      updateItem(item.id, (i) => {
        if (i.type !== "scene") return i
        const rest = (i.byHand ?? []).filter((h) => h.id !== id)
        return { ...i, byHand: line === null ? rest : [...rest, { id, line }] }
      }),
    [updateItem, item.id],
  )
  const num = (v: number[]) => `[${v.map((n) => Math.round(n * 1000) / 1000).join(", ")}]`
  const [opened, setOpened] = useState<Opened | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [rev, setRev] = useState(0)
  useEffect(() => {
    let up = true
    setOpened(null)
    setFailed(null)
    scene.open(entry.file, entry.export).then(
      (o) => up && setOpened(o),
      (e: Error) => up && setFailed(e.message),
    )
    return () => void (up = false)
  }, [entry.file, entry.export])

  const full = opened?.view.size ?? ([1920, 1080] as [number, number])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- by its numbers
  const size = useMemo(() => sized(full, scale), [full[0], full[1], scale])
  const [w, h] = size
  const fps = opened?.view.fps ?? 30
  const three = !opened || opened.description.space !== "2d"
  const timed = !!opened && (opened.view.timed ?? opened.description.timed) && opened.view.frames > 1
  const frames = timed ? opened!.view.frames : 1
  const wrapper = !!opened && (opened.view.file.split("/").pop() ?? "").startsWith(".raea-view-")
  const shownFile = opened?.view.file
  // sequences the timeline retimed, shown on the stage at once, each until the stage has opened the file written with
  // it: the opening that rev `rev` asks for. `owed` counts the timeline's edits shown here whose writes aren't back
  const retimed = useRef<{ by: Record<string, Timing>; rev: number } | null>(null)
  const owed = useRef(0)
  const revNow = useRef(rev)
  revNow.current = rev
  const stage = useStage(shownFile, size, {
    frames,
    rev,
    autoplay: false,
    onOpened: (file, at) => {
      if (wrapper) scene.done(file)
      if (retimed.current && typeof at === "number" && at >= retimed.current.rev) {
        retimed.current = null
        stageNow.current?.retime(null)
      }
    },
  })
  const stageNow = useRef(stage)
  stageNow.current = stage
  // live once the stage has drawn this file, and through its reopening after a write (the stage opens the file again
  // on the frame it was on): the picture, the handles and the pins stay where they are instead of blinking to the still
  const drawn = useRef<string | null>(null)
  if (stage.can && stage.ready && !stage.error && shownFile) drawn.current = shownFile
  const live = stage.can && !stage.error && !!shownFile && (stage.ready || drawn.current === shownFile)
  // while this stage is opening the host draws no new stills beside it: they share the GPU (host/preview/proxies.ts hold)
  const opening = stage.can && !!shownFile && !stage.ready && !stage.error
  useEffect(() => {
    if (!opening) return
    const tell = (ms: number) => void fetch("/host/proxies", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "hold", ms }) }).catch(() => {})
    tell(45_000)
    return () => tell(0)
  }, [opening])
  // while it plays, what is drawn over it follows closely; standing still, it only looks in now and then
  useEffect(() => {
    if (!stage.playing) return
    stir()
    const t = setInterval(() => stir(), 600)
    return () => clearInterval(t)
  }, [stage.playing])

  // ---- the camera: the scene's own until it is moved, then an orbit; a thing alone (a prop, a model) is framed first
  const [orbit, setOrbit] = useState<Orbit | null>(null)
  const orbitNow = useRef<Orbit | null>(null)
  orbitNow.current = orbit
  const home = useRef<Orbit | null>(null)
  const radius = useRef(1)
  const look = useCallback(
    (o: Orbit) => {
      setOrbit(o)
      stir()
      void stage.view({ yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stage.view],
  )
  const own = useCallback(async (): Promise<Orbit | null> => {
    if (orbitNow.current) return orbitNow.current
    if (home.current) return home.current
    const o = await stage.view()
    if (o?.radius) radius.current = o.radius
    return o ? { yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.view])
  const goHome = useCallback(() => {
    setOrbit(null)
    stir()
    const hm = home.current
    void stage.view(hm ? { yaw: hm.yaw, pitch: hm.pitch, distance: hm.distance, target: hm.target } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.view])
  // an eased move of the view, a quarter of a second: a jump loses where you were
  const flight = useRef(0)
  const fly = useCallback(
    async (to: Orbit) => {
      const from = await own()
      if (!from) return look(to)
      const id = ++flight.current
      const t0 = performance.now()
      const step = () => {
        if (flight.current !== id) return
        const t = Math.min(1, (performance.now() - t0) / 260)
        look(between(from, to, t))
        if (t < 1) setTimeout(step, 16)
      }
      step()
    },
    [look, own],
  )
  useEffect(() => {
    home.current = null
    setOrbit(null)
    if (!live || !three) return
    let up = true
    void stage.view().then((o) => {
      if (!up || !o) return
      if (o.radius) radius.current = o.radius
      // a thing alone: out (or in) to where what is really drawn fills the frame. A prop is always framed (its view's
      // camera knows nothing of its size); a model only when it is bigger than its file's numbers said
      if (!wrapper || o.free || !o.radius) return
      // a prop stands with room around it to turn; a model fills its view as its own page does
      const want = (o.radius / Math.sin(0.3)) * (opened?.component ? 1.5 : 1.08)
      if (!opened?.component && want < o.distance * 1.2) return
      home.current = { yaw: o.yaw, pitch: o.pitch, distance: want, target: o.target }
      void stage.view(home.current)
    })
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time an entry goes live
  }, [live, shownFile])
  // the frame it stands on while it stands: what a reopening goes back to. The stage starts every file playing from
  // its first frame, and a frame read in that moment was a few on from where the person was
  const steady = useRef({ frame: 0, since: 0 })
  if (stage.ready && !stage.playing && Date.now() > steady.current.since) steady.current.frame = stage.frame
  // the file opened again (after a write, or at another size): the view it was looked at from and the frame it stood on
  useEffect(() => {
    const o = orbitNow.current
    stir(2500)
    steady.current.since = Date.now() + 1500
    if (!stage.ready) return
    if (o) void stage.view({ yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target })
    if (!stage.playing && timed) stage.seek(steady.current.frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.ready, rev, scale])

  // ---- what is picked, and its code
  const [picked, setPickedRaw] = useState<Picked | null>(null)
  const [hover, setHover] = useState<Picked | null>(null)
  const [code, setCode] = useState<Code | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  const setPicked = useCallback(
    (p: Picked | null) => {
      setPickedRaw(p)
      setSelected(p ? which(p) : null)
    },
    [setSelected],
  )
  // the page's Escape lets go of the selection (DetailView): this follows
  useEffect(() => {
    if (selected === null) setPickedRaw(null)
  }, [selected])
  useEffect(() => {
    setPickedRaw(null)
    setHover(null)
    setCode(null)
  }, [entry.id])
  const key = picked?.key ?? null
  useEffect(() => {
    setCode(null)
    setCodeError(null)
    if (!key || !shownFile) return
    let up = true
    scene.read(shownFile, key).then(
      (c) => up && setCode(c),
      (e: Error) => up && setCodeError(e.message),
    )
    return () => void (up = false)
  }, [key, shownFile, rev])

  // where the picked part stands as the stage draws it (its handles' origin, its parent's space): with the pick, and
  // read again when the stage has opened the file again (a new world) or stands on another frame
  const partKey = picked?.part ? (picked.key ?? picked.entity_key ?? null) : null
  useEffect(() => {
    if (!partKey || !stage.ready) return
    let up = true
    const t = setTimeout(() => {
      void stage.part(partKey).then((p) => up && p && setPickedRaw((was) => (was && (was.key ?? was.entity_key) === partKey ? { ...was, placed: p.placed, ...(was.key ? {} : { entity_key: p.entity_key }) } : was)))
    }, 120)
    return () => {
      up = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partKey, stage.ready, rev, stage.playing ? -1 : stage.frame])
  // wireframe: asked again of each world the stage opens
  useEffect(() => {
    if (!stage.ready) return
    let up = true
    void stage.wire(wire).then((ok) => up && wire && !ok && status("This raea can't draw wireframe yet: it comes with the next engine build"))
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wire, stage.ready, rev, scale])

  // a write: the stage opens the file again on the frame it was on; stamps below an added import move down
  const wrote = useCallback(
    (r: { file: string; shift?: number }) => {
      if (r.shift && picked?.key) setPickedRaw({ ...picked, key: shifted(picked.key, r.file, r.shift) })
      stir(4000)
      setRev((n) => n + 1)
    },
    [picked],
  )
  const fail = useCallback((e: Error) => setCodeError(e.message || String(e)), [])
  const place = useCallback(
    (to: Change) => {
      if (!shownFile || !key) return
      const [what, v] = to.position ? ["position", to.position] : to.rotation ? ["rotation (XYZ Euler, radians)", to.rotation] : ["scale", to.scale ?? [1, 1, 1]]
      const name = picked ? nameOf(picked) : "a part"
      scene.place(shownFile, key, to).then((r) => {
        byHand(`${key.split(/[#|]/)[0]} ${what.split(" ")[0]}`, `${name} (${r.file.split("/").pop()}): ${what} set to ${num(v)}`)
        wrote(r)
      }, fail)
    },
    [shownFile, key, wrote, fail, picked, byHand],
  )
  const setProp = useCallback(
    (k: string, name: string, value: Value) => {
      if (!shownFile) return
      scene.setProp(shownFile, k, name, value).then((r) => {
        byHand(`${k.split(/[#|]/)[0]} ${name}`, `<${r.element?.tag ?? "a part"}> (${r.file.split("/").pop()}:${r.element?.line ?? "?"}): ${name} set to ${JSON.stringify(value)}`)
        wrote({ file: r.file })
      }, fail)
    },
    [shownFile, wrote, fail, byHand],
  )
  const undo = useCallback(() => {
    if (!shownFile || !key) return
    scene.undo(shownFile, key).then((r) => {
      // what the last change said no longer holds: the file is read, not this list, so the line just goes
      updateItem(item.id, (i) => (i.type === "scene" && i.byHand?.length ? { ...i, byHand: i.byHand.slice(0, -1) } : i))
      wrote({ file: r.file })
    }, fail)
  }, [shownFile, key, wrote, fail, updateItem, item.id])
  const remove = useCallback(() => {
    if (!shownFile || !key) return
    const name = picked ? nameOf(picked) : "a part"
    scene.remove(shownFile, key).then((r) => {
      byHand(`${key.split(/[#|]/)[0]} removed`, `${name} removed from ${r.file.split("/").pop()}`)
      setPicked(null)
      wrote({ file: r.file })
    }, fail)
  }, [shownFile, key, wrote, fail, setPicked, picked, byHand])

  // where the picked part is now, and whether its handles stand on it: a part inside a group that moves it has its
  // numbers in that group's space, so its handles would stand somewhere else
  const can = handles(code?.place ?? null)
  const origin = can.position
  const followKey = picked?.part ? (picked.key ?? picked.entity_key ?? null) : null
  const sel = useLocated(stage, live, followKey ? [followKey] : [], origin ? [origin] : [])
  const box = followKey ? (sel.parts[0] ?? null) : (picked?.stage ?? null)
  const originPx = sel.points[0]
  const grounded = !!box && !!originPx && originPx[0] >= box[0] - box[2] * 0.6 && originPx[0] <= box[0] + box[2] * 1.6 && originPx[1] >= box[1] - box[3] * 0.6 && originPx[1] <= box[1] + box[3] * 1.6
  const reach = Math.max(0.02, (picked?.distance ?? orbit?.distance ?? radius.current * 3) * 0.16)
  const motion = code?.motion && Object.keys(code.motion.tracks).length ? code.motion : null
  // where the handles stand: the stage's word when it gives one (a part inside a group that moves it stands where it
  // is drawn), else its code's numbers, trusted only when they land on the part
  const placed = picked?.placed ?? (code?.place && grounded ? placedOf(code.place) : null)
  const gizmo = live && !!picked?.key && !!code?.place && !!placed && tool !== "comment" && tool !== "draw" && tool !== "path"
  // a part its keys move is moved by its keys, not by a handle
  const hands = live && picked?.key && code?.place && placed ? { move: !!can.position && !motion, turn: !!can.rotation, scale: !!can.scale } : null
  const handsKey = hands ? `${hands.move}${hands.turn}${hands.scale}` : ""
  useEffect(() => {
    onClock({ timed, fps, frames, frame: stage.frame, playing: stage.playing, live, play: stage.play, seek: stage.seek, handles: hands, rev, moved: !!orbit })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clock's values
  }, [timed, fps, frames, stage.frame, stage.playing, live, handsKey, rev, !!orbit])
  const act = mode === "move" ? hands?.move : mode === "turn" ? hands?.turn : hands?.scale
  const addKey = useCallback(() => {
    if (!shownFile || !key || !motion) return
    const now = keyPoints({ x: motion.tracks.x?.keys, y: motion.tracks.y?.keys, z: motion.tracks.z?.keys }, origin ?? [0, 0, 0])
    // where it is at this frame, on the axes its tracks move: between the keys either side
    const before = [...now].reverse().find((k) => k.frame <= stage.frame) ?? now[0]
    const after = now.find((k) => k.frame >= stage.frame) ?? now[now.length - 1]
    const t = after.frame === before.frame ? 0 : (stage.frame - before.frame) / (after.frame - before.frame)
    const at = before.point.map((v, i) => v + (after.point[i] - v) * t)
    const to = Object.fromEntries((["x", "y", "z"] as const).flatMap((a, i) => (motion.tracks[a] ? [[a, at[i]]] : [])))
    scene.setKey(shownFile, key, stage.frame, to).then((r) => wrote({ file: r.file }), fail)
  }, [shownFile, key, motion, origin, stage.frame, wrote, fail])

  // ---- the pointer
  const where = (e: { clientX: number; clientY: number; currentTarget: Element }): Px => {
    const r = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }
  const press = useRef<{ x: number; y: number; from: Orbit | null; moved: boolean; mode: "look" | "comment" | "draw" | null; hit?: Picked | null; plane?: PlaneMap | null; start?: [number, number]; surface?: string } | null>(null)
  const asked = useRef(0)
  const hovering = useRef({ busy: false, cost: 0 })
  const [ghost, setGhost] = useState<DrawGhost | null>(null)
  const [region, setRegion] = useState<number | null>(null)
  const [trail, setTrail] = useState<Vec3[]>([])

  /** A level plane of the scene under the pointer: through the part pressed on, else the ground. */
  const levelAt = async (hit: Picked | null): Promise<PlaneMap | null> => {
    const o = await own()
    const far = hit?.distance ?? o?.distance ?? radius.current * 3
    const L = Math.max(0.05, far * 0.25)
    const origin: Vec3 = hit?.point ?? [o?.target[0] ?? 0, 0, o?.target[2] ?? 0]
    const plane: Plane = { origin, u: mul(AXES[0], L), v: mul(AXES[2], L) }
    const l = await stage.locate([], [origin, add(origin, plane.u), add(origin, plane.v), add(origin, add(plane.u, plane.v))])
    return l ? planeMap(plane, l.points as (Px | null)[]) : null
  }

  const onDown = async (e: RPointerEvent<HTMLDivElement>) => {
    if (!live) return
    const looking = e.button !== 0 || e.altKey || tool === null || tool === undefined
    if (e.button === 2) e.preventDefault()
    // the drag stays the surface's when the pointer leaves it (where the window can hold a pointer)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // no capture here: the drag ends at the surface's edge
    }
    const [x, y] = where(e)
    if (looking) {
      press.current = { x: e.clientX, y: e.clientY, from: null, moved: false, mode: "look" }
      const g = press.current
      const from = three ? await own() : null
      if (press.current === g) g.from = from
      return
    }
    if (tool === "comment") {
      const g = (press.current = { x: e.clientX, y: e.clientY, from: null, moved: false, mode: "comment" as const, hit: undefined as Picked | null | undefined })
      const p = await stage.pick(x, y)
      g.hit = p
      return
    }
    if (tool === "draw") {
      const g = (press.current = { x: e.clientX, y: e.clientY, from: null, moved: false, mode: "draw" as const, plane: undefined as PlaneMap | null | undefined, start: undefined as [number, number] | undefined, surface: undefined as string | undefined })
      const hit = await stage.pick(x, y)
      const part = hit?.part ? hit : (hit?.under ?? null)
      const plane = await levelAt(part?.point ? part : null)
      g.plane = plane
      g.surface = part?.key ?? undefined
      if (plane) g.start = plane.toPlane(x, y)
      else status("That floor is edge-on from here: turn the view and draw again")
      return
    }
    if (tool === "path") {
      const p = await stage.pick(x, y)
      const part = p?.part ? p : (p?.under ?? null)
      let point = part?.point
      if (!point) {
        const plane = await levelAt(null)
        point = plane?.toWorld(x, y)
      }
      if (point) setTrail((t) => [...t, point])
    }
  }
  const footprint = (g: NonNullable<typeof press.current>, x: number, y: number): DrawGhost | null => {
    if (!g.plane || !g.start) return null
    const [a, b] = g.plane.toPlane(x, y)
    const p0 = g.plane.plane
    const from = add(p0.origin, add(mul(p0.u, g.start[0]), mul(p0.v, g.start[1])))
    const to = add(p0.origin, add(mul(p0.u, a), mul(p0.v, b)))
    const [wx, wz] = [Math.abs(to[0] - from[0]), Math.abs(to[2] - from[2])]
    const side = shape === "sphere" || shape === "cylinder" || shape === "cone" ? Math.max(wx, wz) : 0
    const sx = side || wx
    const sz = side || wz
    const sy = shape === "plane" ? 0 : shape === "sphere" ? sx : Math.max(0.01, Math.min(sx, sz))
    return { base: [(from[0] + to[0]) / 2, p0.origin[1], (from[2] + to[2]) / 2], size: [sx, sy, sz] }
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!live) return
    const g = press.current
    const [x, y] = where(e)
    if (g) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 4) g.moved = true
      if (!g.moved) return
      if (g.mode === "look" && g.from) {
        const r = e.currentTarget.getBoundingClientRect()
        const [dx, dy] = [e.clientX - g.x, e.clientY - g.y]
        // Shift or the middle button slides from any mode; else what the view's toolbar has on
        const how = e.shiftKey || e.buttons === 4 ? "pan" : nav
        if (how === "pan") return look(slid(g.from, (dx / r.width) * w, (dy / r.height) * h, metresPerPx(g.from, h)))
        if (how === "zoom") return look(dollied(g.from, dy * 3, Math.max(1, radius.current * 40)))
        return look(turned(g.from, dx, dy, r.width, r.height))
      }
      if (g.mode === "comment" && g.hit?.point) {
        const r = e.currentTarget.getBoundingClientRect()
        const px = Math.hypot(((e.clientX - g.x) / r.width) * w, ((e.clientY - g.y) / r.height) * h)
        return setRegion(px * metresPerPx({ yaw: 0, pitch: 0, distance: g.hit.distance ?? 1, target: [0, 0, 0] }, h))
      }
      if (g.mode === "draw") return (stir(), setGhost(footprint(g, x, y)))
      return
    }
    // nothing is outlined while it plays (parts move under the pointer, and each ask is a ray through every mesh)
    if (tool === "draw" || tool === "path" || stage.playing) return
    // one ask at a time, and no sooner than three times as long as the last took: a pick is a ray through every
    // triangle drawn, and on a heavy scene pointing must not be what slows it
    const now = performance.now()
    if (hovering.current.busy || now - asked.current < Math.max(70, hovering.current.cost * 3)) return
    asked.current = now
    hovering.current.busy = true
    void stage.pick(x, y).then(
      (p) => {
        hovering.current = { busy: false, cost: performance.now() - now }
        setHover(p)
      },
      () => (hovering.current.busy = false),
    )
  }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const g = press.current
    press.current = null
    if (!live || !g) return
    const [x, y] = where(e)
    const t = timed ? stage.frame / fps : undefined
    if (g.mode === "look") {
      // a click, not a drag: the part under it is picked (nothing there lets go of the pick)
      if (!g.moved && e.button === 0 && !e.altKey) void stage.pick(x, y).then((p) => setPicked(p))
      return
    }
    if (g.mode === "comment") {
      const done = (p: Picked | null | undefined) => {
        const part = p?.part ? p : (p?.under ?? null)
        const at: Px = g.moved ? [((g.x - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.getBoundingClientRect().width) * w, ((g.y - e.currentTarget.getBoundingClientRect().top) / e.currentTarget.getBoundingClientRect().height) * h] : [x, y]
        const o = orbitNow.current
        const pin: Pin = {
          kind: "place",
          x: at[0] / w,
          y: at[1] / h,
          ...(t !== undefined && { t }),
          ...(p && { part: nameOf(part ?? p) }),
          ...(part?.point && {
            space: { point: part.point, entry: entry.id, ...(part.key && { key: part.key }), ...(g.moved && region && region > 0.001 && { radius: Math.round(region * 1000) / 1000 }), ...(o && { view: { yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target } }) },
          }),
        }
        setRegion(null)
        setDraft(pin)
        stage.play(false)
      }
      if (g.hit !== undefined) done(g.hit)
      else void stage.pick(x, y).then(done)
      return
    }
    if (g.mode === "draw") {
      const f = footprint(g, x, y)
      setGhost(null)
      if (!f || !shownFile || Math.max(f.size[0], f.size[2]) < 0.005) return
      if (wrapper) return status("A prop or a model alone has no scene to draw into: open the scene it is used in")
      scene.draw(shownFile, g.surface, { shape, base: f.base, size: f.size }).then(
        (r) => {
          status(`Drew ${r.name} into ${r.file.split("/").pop()}`)
          byHand(`${r.key} drawn`, `${r.name} drawn into ${r.file.split("/").pop()}: a ${shape} ${num(f.size)} m standing at ${num(f.base)}`)
          pending.current = add(f.base, [0, Math.max(0.005, f.size[1] / 2), 0])
          setTool(null)
          wrote({ file: r.file, shift: r.shift })
        },
        (err: Error) => status(err.message),
      )
    }
  }
  // a part just drawn is picked once the stage shows it
  const pending = useRef<Vec3 | null>(null)
  useEffect(() => {
    const p = pending.current
    if (!live || !p) return
    let up = true
    const t = setTimeout(() => {
      void stage.locate([], [p]).then((l) => {
        const at = l?.points[0]
        if (!up || !at) return
        pending.current = null
        void stage.pick(at[0], at[1]).then((got) => up && got && setPicked(got))
      })
    }, 350)
    return () => {
      up = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, rev, stage.frame])

  const onWheel = async (e: React.WheelEvent<HTMLDivElement>) => {
    if (!live || !three) return
    const from = await own()
    if (from) look(dollied(from, e.deltaY, Math.max(1, radius.current * 40)))
  }

  // a path drawn as a note: Enter (or the line over the bar) ends it and opens the composer on its first point
  const endTrail = useCallback(() => {
    setTrail((pts) => {
      if (pts.length > 1) {
        const o = orbitNow.current
        void stage.locate([], [pts[0]]).then((l) => {
          const at = l?.points[0]
          setDraft({ kind: "place", x: at ? at[0] / w : 0.5, y: at ? at[1] / h : 0.5, ...(timed && { t: stage.frame / fps }), part: "a path", space: { point: pts[0], entry: entry.id, path: pts, ...(o && { view: { yaw: o.yaw, pitch: o.pitch, distance: o.distance, target: o.target } }) } })
          stage.play(false)
        })
      }
      return []
    })
    setTool("comment")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, timed, fps, w, h, stage.frame])
  useEffect(() => {
    if (tool !== "path") setTrail([])
    if (tool !== "draw") setGhost(null)
    if (tool === "path") status(<span>Click points through the scene · <button type="button" className="text-ink underline-offset-2 hover:underline" onClick={endTrail} data-testid="path-done">Enter to finish</button></span>)
    else if (tool === "draw") status("Drag on a surface to lay it out")
    else status(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  // ---- keys: walking, the handles' modes, framing, ending a path
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as Element | null
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || el?.closest?.('[role="slider"]')) return
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === "z" && code?.undoable) {
          e.preventDefault()
          undo()
        }
        return
      }
      if (e.key === "Enter" && tool === "path") return (e.preventDefault(), endTrail())
      if (!live) return
      const k = e.key.toLowerCase()
      if (!three) return
      const steps: Record<string, [number, number, number]> = { arrowup: [1, 0, 0], arrowdown: [-1, 0, 0], arrowleft: [0, -1, 0], arrowright: [0, 1, 0], pageup: [0, 0, 1], pagedown: [0, 0, -1] }
      const s = steps[k]
      if (!s) return
      e.preventDefault()
      void own().then((o) => {
        if (!o) return
        const by = Math.max(0.02, o.distance * (e.shiftKey ? 0.2 : 0.06))
        look(walked(o, s[0] * by, s[1] * by, s[2] * by))
      })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  // ---- what the view around it asks: a comment's own view, the scene's camera, the scene's check
  const [findings, setFindings] = useState<{ frame: number; list: Finding[] } | "busy" | null>(null)
  handle.current = {
    wrote: () => {
      owed.current = Math.max(0, owed.current - 1)
      wrote({ file: entry.file })
    },
    retime: (by) => {
      if (!by) {
        owed.current = 0
        retimed.current = null
        return stage.retime(null)
      }
      owed.current++
      retimed.current = { by: { ...retimed.current?.by, ...by }, rev: revNow.current + owed.current }
      stage.retime(retimed.current.by)
    },
    lookAt: (view) => {
      if (!live || !three) return
      // the view it was written from; one written from the scene's own camera goes back to that camera
      if (view) return void fly(view)
      goHome()
    },
    frame: () => {
      if (!live || !three) return
      // onto the picked part, close enough to work on; with none, onto everything drawn
      const p = placed?.world.translation ?? picked?.point
      if (p) return void own().then((o) => o && fly(framed(o, p, Math.max(0.05, reach * 1.6))))
      void stage.view().then((v) => v && void own().then((o) => o && fly(framed(o, orbitNow.current ? o.target : v.target, Math.max(0.1, v.radius ?? radius.current)))))
    },
    home: () => live && goHome(),
    check: () => {
      if (!shownFile || wrapper) return status("A prop or a model alone has nothing to rest on: check the scene it is used in")
      setFindings("busy")
      scene.check(shownFile, stage.frame).then(
        (r) => setFindings({ frame: r.frame, list: r.findings }),
        (e: Error) => (setFindings(null), status(e.message)),
      )
    },
  }
  useEffect(() => () => void (handle.current = null), [handle])

  // ---- drawing
  const ghostCorners = useMemo(() => {
    if (!ghost) return []
    const [sx, sy, sz] = ghost.size
    const out: Vec3[] = []
    for (const y of [0, sy]) for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push(add(ghost.base, [(dx * sx) / 2, y, (dz * sz) / 2]))
    return out
  }, [ghost])
  const ghostAt = useLocated(stage, live && !!ghost, [], ghostCorners, 50)
  const trailAt = useLocated(stage, live && trail.length > 0, [], trail)
  // the part under the pointer is outlined, but not one that fills the picture (a floor, a sky: its box is the frame's,
  // and stood over everything while the pointer rested)
  const out = hover && hover.stage && tool !== "draw" && tool !== "path" && which(hover) !== which(picked) && hover.stage[2] * hover.stage[3] < 0.45 * w * h ? hover : null
  const pct = (r: [number, number, number, number]) => ({ left: `${(r[0] / w) * 100}%`, top: `${(r[1] / h) * 100}%`, width: `${(r[2] / w) * 100}%`, height: `${(r[3] / h) * 100}%` })
  const error = failed ?? stage.error
  const cursor = !live ? undefined : tool === "comment" ? "cursor-cell" : tool === "draw" || tool === "path" ? "cursor-crosshair" : nav === "zoom" ? "cursor-ns-resize" : nav === "pan" ? "cursor-move" : "cursor-grab active:cursor-grabbing"
  const edge = (a: number, b: number) => {
    const [p, q] = [ghostAt.points[a], ghostAt.points[b]]
    return p && q ? <line key={`${a}-${b}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} /> : null
  }

  return (
    <div className="relative max-h-full max-w-full overflow-visible" style={{ aspectRatio: `${w} / ${h}`, width: `min(100cqw, 100cqh * ${w / h})` }} data-testid="scene-inspector" data-entry={entry.id} data-live={live} data-three={three} data-timed={timed} data-free={!!orbit}>
      <div className="absolute inset-0 overflow-hidden rounded-md bg-black ring-1 ring-line">
        <HostImg key={entry.file} src={posterUrl(entry.file)} alt="" className={cn("absolute inset-0 size-full object-contain transition-opacity duration-200", live && "opacity-0")} data-testid="scene-poster" />
        {stage.can && shownFile && <img data-raea-stage="" alt="" className={cn("absolute inset-0 size-full object-contain", !live && "opacity-0")} data-testid="scene-live" />}
        {over}
        {!live && !error && (
          <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center" data-testid="scene-opening">
            <span className="flex items-center gap-2 rounded-md border border-line bg-overlay/90 px-2.5 py-1 text-2xs text-ink-3">
              {stage.can ? (
                <>
                  <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
                  Building the scene
                </>
              ) : (
                "A still: the scene opens live in the raea app"
              )}
            </span>
          </span>
        )}
      </div>
      <div
        className={cn("absolute inset-0 touch-none select-none", cursor)}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => ((press.current = null), setGhost(null), setRegion(null))}
        onPointerLeave={() => setHover(null)}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => tool === null && handle.current?.frame()}
        data-testid="scene-surface"
      >
        {out?.stage && (
          <span className="pointer-events-none absolute rounded-[3px] ring-1 ring-accent/70" style={pct(out.stage)} data-testid="scene-hover">
            <span className="absolute bottom-full left-0 mb-0.5 max-w-48 truncate rounded-sm bg-accent px-1 text-[10px] leading-4 text-white">{nameOf(out)}</span>
          </span>
        )}
        {picked && box && <span className="pointer-events-none absolute rounded-[3px] ring-2 ring-accent" style={pct(box)} data-testid="scene-selected" />}
        {motion && picked?.key && live && (
          <MotionPath stage={stage} live={live} size={size} motion={motion} rest={origin ?? [0, 0, 0]} reach={reach} frame={stage.frame} onSeek={(f) => (stage.play(false), stage.seek(f))} onKey={(frame, to) => shownFile && key && scene.setKey(shownFile, key, frame, to).then((r) => (byHand(`${key.split(/[#|]/)[0]} key ${frame}`, `${picked ? nameOf(picked) : "a part"} (${r.file.split("/").pop()}): its motion's key at frame ${frame} set to ${JSON.stringify(to)}`), wrote({ file: r.file })), fail)} />
        )}
        {gizmo && act && <Gizmo key={partKey ?? ""} stage={stage} live={live} size={size} mode={mode} place={code!.place!} placed={placed!} reach={reach} onHold={(to) => (partKey ? stage.hold(partKey, to) : undefined)} onChange={place} />}
        <Pins item={item} entry={entry.id} stage={stage} live={live} size={size} timed={timed} />
        <SceneLabels item={item} entry={entry.id} stage={stage} live={live} size={size} />
        {(ghost || trail.length > 0 || region) && (
          <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
            {ghost && (
              <g stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" fill="none" data-testid="draw-ghost">
                {[[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].map(([a, b]) => edge(a, b))}
              </g>
            )}
            {trail.length > 0 && (
              <g data-testid="path-trail">
                <path d={trailAt.points.filter((p): p is Px => !!p).map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join("")} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="1 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                {trailAt.points.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={4} fill="var(--accent)" />)}
              </g>
            )}
          </svg>
        )}
        {ghost && (
          <span className="tabular pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-md bg-overlay px-2 py-0.5 font-mono text-2xs text-ink ring-1 ring-line-strong" data-testid="draw-size">
            {length(ghost.size[0])} × {length(ghost.size[2])}{ghost.size[1] ? ` × ${length(ghost.size[1])}` : ""}
          </span>
        )}
      </div>
      {picked && <Details picked={picked} code={code} error={codeError} note={picked.key && code?.place && can.position && live && !placed && box && originPx !== undefined ? "It stands inside a group that moves it, and this raea doesn't say where: its handles come with the next engine build" : undefined} onPlace={place} onProp={setProp} onUndo={undo} onRemove={remove} onClose={() => setPicked(null)} onAddKey={motion ? addKey : undefined} frame={stage.frame} component={opened?.component} onDefault={(name, value) => opened?.component && scene.setDefault(entry.file, opened.component.export, name, value).then((r) => (byHand(`${entry.id} default ${name}`, `${opened.component!.export} (${r.file.split("/").pop()}): its ${name} now defaults to ${JSON.stringify(value)}`), wrote({ file: r.file })), fail)} />}
      {findings && (
        <section aria-label="The scene's check" onPointerDown={(e) => e.stopPropagation()} className="absolute top-4 left-4 z-10 flex max-h-[60%] w-80 flex-col overflow-hidden rounded-xl border border-line-strong bg-raised/95 text-xs shadow-[0_12px_40px_-12px_rgb(0_0_0/0.6)] backdrop-blur" data-testid="scene-check">
          <header className="flex items-center gap-2 border-b border-line px-3 py-2">
            <span className="flex-1 font-medium text-ink">{findings === "busy" ? "Checking what rests, floats and clips…" : findings.list.length ? `${findings.list.length} found at frame ${findings.frame}` : `Nothing floats, sinks or clips at frame ${findings.frame}`}</span>
            <button type="button" aria-label="Close" onClick={() => setFindings(null)} className="text-ink-4 hover:text-ink">×</button>
          </header>
          {findings !== "busy" && findings.list.length > 0 && (
            <ol className="min-h-0 space-y-1.5 overflow-y-auto px-3 py-2">
              {findings.list.map((f, i) => (
                <li key={i} className="flex gap-2">
                  <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", f.severity === "error" ? "bg-fail" : "bg-warn")} aria-label={f.severity} />
                  <span className="text-ink-2">{f.what}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      {error && (
        <p className="absolute right-4 bottom-4 left-4 max-h-[40%] overflow-y-auto rounded-md border border-fail/40 bg-overlay px-3 py-2 text-xs text-fail" data-testid="scene-error">
          {error}
        </p>
      )}
    </div>
  )
}
