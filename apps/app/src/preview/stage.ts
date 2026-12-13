// The engine's stage as a preview drives it (raea docs/preview.feature PV1, PV4): a composition shown and played, its
// frame followed, what's under a point picked (a 3D part or a page element, engine/page/stage stage.pick), the 3D
// looked at from a free camera (stage.view), and props set as it plays (stage.props). In the raea app only: Chrome has
// no stage, and `can` says so.
import { useCallback, useEffect, useRef, useState } from "react"
import { engine } from "@/compositions/live"

/** What stage.pick answers: a 3D part (`part`) or a page element, in the stage's pixels. */
export interface Picked {
  part?: boolean
  id?: number
  kind: string
  /** where its JSX is written: file:line:col, its list index after #, its uses after | */
  key?: string | null
  /** how a part with no key (a loaded model's own mesh) is asked for again: "entity:BITS" */
  entity_key?: string
  /** the page's element that lies over the part and gave way to it (one that covers the frame: a sheen, a grade) */
  over?: Picked
  name?: string
  /** the components it was drawn in, nearest first */
  owner: string
  /** its box on the stage, px */
  stage?: [number, number, number, number]
  props: Record<string, unknown>
  text: string
  /** where the pointer's ray met a part, in the world */
  point?: [number, number, number]
  distance?: number
  /** the part behind an element */
  under?: Picked
  /** where a part stands (docs/scene-feed.feature SF4c), from a stage that answers it */
  placed?: Placed
}

export interface Trs {
  translation: [number, number, number]
  /** a quaternion [x, y, z, w] */
  rotation: [number, number, number, number]
  scale: [number, number, number]
}

/** A part's place in its parent's space and in the world, and its parent's matrix in the world (16 numbers, column by
 *  column; null at the top). */
export interface Placed {
  local: Trs
  world: Trs
  parent: number[] | null
}

/** Where a click that meets nothing looks next, nearest first: rings 4 and 8 px out, so a cable or a glowing line a few
 *  pixels wide over nothing is still picked (the actor's Cable, a lone kit line) */
const NEAR: [number, number][] = [4, 8].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((i): [number, number] => [Math.round(r * Math.cos((i * Math.PI) / 4)), Math.round(r * Math.sin((i * Math.PI) / 4))]))

/** A pick at (x, y), or when nothing is there (not even a page element), the nearest part a ring out: each ring asked
 *  at once. A click that meets anything keeps what it met. */
export async function pickNear(at: (x: number, y: number) => Promise<Picked | null>, x: number, y: number): Promise<Picked | null> {
  const hit = await at(x, y)
  if (hit) return hit
  for (const ring of [NEAR.slice(0, 8), NEAR.slice(8)]) {
    const got = await Promise.all(ring.map(([dx, dy]) => at(x + dx, y + dy)))
    const part = got.find((p) => p?.part)
    if (part) return part
  }
  return null
}

/** The file a pick's key names (its `file:line:col` before any `#` or `|`). */
const keyFile = (key?: string | null) => key?.split(/[#|]/)[0].replace(/:\d+:\d+$/, "") ?? ""

/** A pick on the preview's own frame (the background of the `.raea-view-…` or `.raea-preview-…` file that stands a
 * lone component, a model or a still up) is not a part of the piece: it answers the part behind it, or nothing.
 * Selecting it left an inspector and a note box nothing could be written to ("that is the preview's own frame"). A 3D
 * part keyed there stays: a model's view draws its `<Model>` in that file, and its parts are the piece. */
export function ownPart(p: Picked | null): Picked | null {
  if (!p || p.part) return p
  const base = keyFile(p.key).split("/").pop() ?? ""
  if (!/^\.raea-(view|preview)-/.test(base)) return p
  return p.under ? ownPart(p.under) : null
}

export interface Orbit {
  yaw: number
  pitch: number
  distance: number
  target: [number, number, number]
  /** the scene's radius, when the composition's own camera is asked */
  radius?: number
  free: boolean
}

interface Status {
  showing: string | null
  frame: number
  playing: boolean
  fps: number
  painted: number
  size: [number, number]
  error: string | null
}

export interface StageControl {
  /** the app has a stage */
  can: boolean
  /** it has drawn a frame of this file */
  ready: boolean
  playing: boolean
  frame: number
  error: string | null
  play: (on: boolean) => void
  seek: (frame: number) => void
  pick: (x: number, y: number) => Promise<Picked | null>
  /** what's right at that point, nothing near it tried (pick's rings): for asking many points at once */
  pickAt: (x: number, y: number) => Promise<Picked | null>
  /** the view as it is; with an orbit, set; with null, the composition's own camera again */
  view: (to?: Omit<Orbit, "free" | "radius"> | null) => Promise<Orbit | null>
  /** where those parts (by key) and world points are on the stage now, px; null for one not drawn or behind */
  locate: (keys: string[], points: [number, number, number][]) => Promise<Located | null>
  /** the part a key names as it stands now (its entity and where it stands); null when none is drawn, or the stage is
   *  one that doesn't answer it */
  part: (key: string) => Promise<{ entity_key: string; placed: Placed } | null>
  /** that part drawn at a place in its parent's space until it is let go of (null): how a drag looks while it is
   *  dragged; nothing is written. False where the stage can't */
  hold: (key: string, to: Trs | null) => Promise<boolean>
  /** every mesh drawn as its edges over its shading; false where the stage can't */
  wire: (on: boolean) => Promise<boolean>
  /** sequences retimed by name (raea's <Sequence> takes them over its own `from` and `durationInFrames`), on the stage
   *  at once and kept over every opening of the file until null takes them off */
  retime: (by: Retimed | null) => void
}

/** Sequences by name, their timing as their own props say it */
export type Retimed = Record<string, { from: number; durationInFrames: number }>

export interface Located {
  parts: ([number, number, number, number] | null)[]
  points: ([number, number] | null)[]
}

const call = <T,>(name: string, args?: unknown) => engine()?.call<T>(name, args) ?? Promise.reject(new Error("no stage here"))

/** `file` on the stage at `size`, opened again when `rev` changes; `props` set over its defaults as they change,
 *  without reopening it, and sequences retimed (`retime`) the moment they are. A timed piece loops over its `frames`. */
export function useStage(file: string | undefined, size: [number, number], o: { frames: number; rev?: unknown; props?: Record<string, unknown>; autoplay?: boolean; /** the stage has opened (bundled) the file, as `rev` asked */ onOpened?: (file: string, rev: unknown) => void }): StageControl {
  const can = !!engine()
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  const shown = useRef<string | null>(null)
  const props = useRef(o.props)
  props.current = o.props
  const retimed = useRef<Retimed | undefined>(undefined)
  // what the stage's props are: the piece's, and the sequences retimed (none: as their code says)
  const sent = () => (retimed.current && Object.keys(retimed.current).length ? { ...props.current, __raeaSequences: retimed.current } : props.current)
  // the frame the same file opened again is being put back on: said as the frame until the stage is there, so what
  // follows it (a timeline's playhead) doesn't go to the first frame and back while the stage opens it (TL13a)
  const back = useRef<number | null>(null)
  const loop = useRef(o.frames)
  loop.current = o.frames
  const opened = useRef(o.onOpened)
  opened.current = o.onOpened
  // where it was, so the same file opened again (it was written: a prop set in its code) stands on the same frame
  const last = useRef<{ file: string; frame: number; playing: boolean } | null>(null)
  // whether it was last asked to play or to stand (the stage plays a file it opens until told otherwise)
  const intent = useRef(o.autoplay !== false)
  // only once it is open and put where it was: a status read while the stage is still opening the file again (it
  // starts every file playing from its first frame) said "playing", and the reopening after that one played on by
  // itself (two changes in a row from the scene inspector, 11-13)
  // and only while the stage says what was last asked of it: its thread opens a file for seconds with "play" and
  // "seek" waiting behind, saying "playing" all the while
  // and not while it is being put back: a status between its play and its seek said the frame it opened on
  if (status?.showing && file && shown.current === file && status.playing === intent.current && back.current === null) last.current = { file, frame: Math.max(0, status.frame), playing: intent.current }

  useEffect(() => {
    if (!can || !file) return
    let up = true
    let told = false
    // the stage has taken the seek that puts it back: what it says from then on is where it is
    let settled = false
    const rev = o.rev
    setStatus(null)
    setError(null)
    shown.current = null
    back.current = last.current?.file === file ? last.current.frame : null
    call("stage.show", { src: file, w: size[0], h: size[1] })
      .then(() => {
        const p = sent()
        return p && Object.keys(p).length ? call("stage.props", { props: p }) : undefined
      })
      .then(() => {
        const was = last.current?.file === file ? last.current : null
        intent.current = was ? was.playing : o.autoplay !== false
        if (was)
          return call("stage.play", { on: was.playing })
            .then(() => call("stage.seek", { frame: back.current ?? was.frame }))
            .then(() => {
              // play and seek answer once sent; the stage's thread answers a locate when it comes to it, after them.
              // (A status read in between can be the one from before it opened the file again: 11-14 that one put
              // the frame back at once, and the opening then said its first frame)
              void call("stage.locate", { keys: [], points: [] }).then(
                () => void (settled = true),
                () => void (settled = true),
              )
            })
        return o.autoplay === false ? call("stage.play", { on: false }).then(() => call("stage.seek", { frame: 0 })) : undefined
      })
      .then(() => up && (shown.current = file))
      .catch((e: Error) => {
        if (!up) return
        back.current = null
        setError(e.message || String(e))
      })
    const read = setInterval(() => {
      const after = settled
      call<Status>("stage.status").then(
        (s) => {
          if (!up) return
          // put back: read after the stage took the seek (or found it couldn't open the file)
          if (back.current !== null && after) back.current = null
          setStatus(s)
          // stage.show answers before the stage's own thread has opened the file: it is told opened (a wrapper may
          // leave the project's folder) only once a frame of it is drawn, or it failed on it
          if (!told && s.showing === file && (s.painted > 0 || s.error)) {
            told = true
            opened.current?.(file, rev)
          }
          // a timed piece plays round: back to its first frame after its last
          if (s.playing && loop.current > 1 && s.frame >= loop.current - 1) call("stage.seek", { frame: 0 }).catch(() => {})
        },
        () => {},
      )
    }, 100)
    return () => {
      up = false
      clearInterval(read)
      call("stage.show", { src: null }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, file, o.rev, size[0], size[1]])

  // props as they change: the frame it is on drawn again with them
  const key = JSON.stringify(o.props ?? {})
  const first = useRef(true)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    if (!can || !shown.current) return
    const t = setTimeout(() => call("stage.props", { props: sent() ?? {} }).catch((e: Error) => setError(e.message || String(e))), 30)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // sequences retimed: sent the moment they're asked, from the hand's own event (waiting for the render it sets off
  // was a window frame or two late, 11-14), so a timeline's edit is on the stage before the file written with it is
  // opened again; sent ahead of that opening, they reach the piece it replaces. Standing still, the frame is stepped
  // again after them: the stage draws the frame its props were set on before the piece has taken them (the 11-14
  // harness: a paused stage showed retimed props only once something stepped it)
  const statusNow = useRef(status)
  statusNow.current = status
  const fileNow = useRef(file)
  fileNow.current = file
  const retime = useCallback(
    (by: Retimed | null) => {
      retimed.current = by ?? undefined
      if (!can || !fileNow.current) return
      void call("stage.props", { props: sent() ?? {} }).catch(() => {})
      // sent behind them, not after their answer: the stage takes its calls in order, and the answer came back
      // through this page's thread, busy drawing the edit, a window frame or more later (11-14: 7 of 16 edits)
      const s = statusNow.current
      if (s && !s.playing && back.current === null) void call("stage.seek", { frame: Math.max(0, s.frame) }).catch(() => {})
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [can],
  )

  // asked while the file is opened again: what it is put back to (the stage takes them after its own putting back,
  // which is sent at once). The inspector seeks its steady frame as a write reopens it, and that had let go of the
  // frame kept, so the playhead went to the first frame and back (11-14)
  const play = useCallback((on: boolean) => {
    intent.current = on
    if (back.current !== null && last.current) last.current = { ...last.current, playing: on }
    void call("stage.play", { on }).catch(() => {})
  }, [])
  const seek = useCallback((frame: number) => {
    const f = Math.max(0, Math.round(frame))
    if (back.current !== null) {
      back.current = f
      if (last.current) last.current = { ...last.current, frame: f }
    }
    void call("stage.seek", { frame: f }).catch(() => {})
  }, [])
  const pickAt = useCallback((x: number, y: number) => call<Picked | null>("stage.pick", { x, y }).then(ownPart, () => null), [])
  const pick = useCallback((x: number, y: number) => pickNear(pickAt, x, y), [pickAt])
  const view = useCallback((to?: Omit<Orbit, "free" | "radius"> | null) => call<Orbit | null>("stage.view", to === null ? { free: false } : (to ?? {})).catch(() => null), [])
  const locate = useCallback((keys: string[], points: [number, number, number][]) => call<Located | null>("stage.locate", { keys, points }).catch(() => null), [])
  const part = useCallback((key: string) => call<{ entity_key: string; placed: Placed } | null>("stage.part", { key }).catch(() => null), [])
  const hold = useCallback((key: string, to: Trs | null) => call<boolean>("stage.hold", to ? { key, ...to } : { key, release: true }).then((ok) => ok === true, () => false), [])
  const wire = useCallback((on: boolean) => call<boolean>("stage.wire", { on }).then((ok) => ok === true, () => false), [])
  // the stage's own error first: a piece that failed to open also fails the props sent after it ("the stage shows
  // nothing"), which said nothing of why
  const b = back.current
  return { can, locate, ready: !!status && status.painted > 0 && !!status.showing, playing: b !== null ? intent.current : !!status?.playing && intent.current, frame: b ?? Math.max(0, status?.frame ?? 0), error: status?.error ?? error ?? null, play, seek, pick, pickAt, view, part, hold, wire, retime }
}

/** A drag's turn of an orbit: `dx`, `dy` px across a stage `w` by `h` px. The stage's width is half a turn about, its
 *  height a quarter turn over; pitch is held short of straight up and down. */
export function turned(o: Orbit, dx: number, dy: number, w: number, h: number): Orbit {
  return { ...o, yaw: o.yaw - (dx * Math.PI) / Math.max(1, w), pitch: Math.max(-1.5, Math.min(1.5, o.pitch + (dy * Math.PI) / 2 / Math.max(1, h))), free: true }
}

/** How far out the wheel goes: forty of the scene's radii, where it is still a tenth of the frame's height (further
 *  and a model was a dot, then nothing, with no way to tell where it went); a kilometre when the radius isn't known. */
export const farthest = (o: Orbit) => (o.radius ? Math.max(1, o.radius * 40) : 1000)

/** A point (stage px, as stage.locate places it; null behind the camera) inside the frame's middle, a tenth in from
 *  each edge: the camera is on it. */
export const sees = (p: [number, number] | null | undefined, w: number, h: number) => !!p && p[0] >= w * 0.1 && p[0] <= w * 0.9 && p[1] >= h * 0.1 && p[1] <= h * 0.9

/** A wheel's push in or pull out: a notch is a tenth of the way, never through the target and never out of sight. */
export function dollied(o: Orbit, deltaY: number): Orbit {
  return { ...o, distance: Math.min(farthest(o), Math.max(0.05, o.distance * Math.exp(Math.max(-1, Math.min(1, deltaY / 500))))), free: true }
}

/** The key's file, line and column ("card.tsx:4:7#2|lab.tsx:8:9" → card.tsx, 4, 7). */
export function placeOf(key: string | null | undefined): { file: string; line: number; col: number; index?: string } | null {
  const m = /^(.*?):(\d+):(\d+)(?:#([^|]*))?/.exec(key ?? "")
  return m ? { file: m[1], line: Number(m[2]), col: Number(m[3]), ...(m[4] !== undefined ? { index: m[4] } : {}) } : null
}
