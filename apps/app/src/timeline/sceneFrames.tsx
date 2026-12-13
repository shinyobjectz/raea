// A 3D scene played from frames drawn ahead of it (raea docs/timeline.feature TL10f): a scene the stage can't play
// at its own rate is drawn by the host a few seconds at a time, from the playhead on, and kept by what each range
// is drawn from, so an edit draws again only the ranges it is on. The ranges kept show as the bar on the scene's
// timeline; Play runs them over the stage, from the scene's own camera, and hands back to the stage where none is
// kept yet. Looking around (the view off the scene's camera) is always the live stage.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { mediaUrl } from "@/model/data"
import type { SceneClock } from "@/scene/Inspector"
import { cn } from "@/lib/cn"
import { joined, type Range } from "./sdk"

export interface Drawn {
  media: string
  a: number
  b: number
}

/** A range drawn in one ask is this many seconds: the grid is fixed, so a range's frames are found again after an edit */
const CHUNK = 3
const STORE = "raea.scene.drawn"

const ask = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const r = await fetch("/host/scene", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return (await r.json()) as T
}

/** The scene's length as its grid of ranges; an end shorter than a second goes with the range before it. */
export const grid = (frames: number, fps: number): Range[] => {
  const n = Math.max(1, Math.round(CHUNK * fps))
  const out = Array.from({ length: Math.ceil(frames / n) }, (_, i): Range => [i * n, Math.min(frames, (i + 1) * n)])
  const last = out[out.length - 1]
  if (out.length > 1 && last[1] - last[0] < fps) out.splice(-2, 2, [out[out.length - 2][0], last[1]])
  return out
}

/** The ranges to draw, the one the playhead is in first, then on to the end, then what is behind it. */
export const order = (windows: Range[], frame: number): Range[] => [...windows.filter(([, b]) => b > frame), ...windows.filter(([, b]) => b <= frame)]

const kept = () => {
  try {
    return localStorage.getItem(STORE) === "1"
  } catch {
    return false
  }
}

export interface SceneFrames {
  /** whether frames are drawn ahead and played (the person's choice, kept) */
  on: boolean
  toggle: () => void
  drawn: Drawn[]
  /** the ranges kept, for the timeline's bar */
  ready: Range[]
  /** the frames kept, of the scene's */
  have: number
  /** what every range kept for the scene takes on disk (its earlier states too), and clearing them */
  bytes: number
  forget: () => void
  error?: string
}

/** The frames kept for the scene at `file`, and while `on` and `can` (the scene is live, timed, and this computer isn't
 *  short of memory) the rest drawn in turn from the playhead on. `rev` counts the writes to the file: what is kept
 *  is asked again after one, and only what the edit changed is drawn. */
export function useSceneFrames(file: string | undefined, o: { frames: number; fps: number; frame: number; rev: number; can: boolean }): SceneFrames {
  const [on, setOn] = useState(kept)
  const [drawn, setDrawn] = useState<Drawn[]>([])
  const [error, setError] = useState<string>()
  const [bytes, setBytes] = useState(0)
  const [cleared, setCleared] = useState(0)
  const windows = useMemo(() => (file && o.frames > 0 ? grid(o.frames, o.fps) : []), [file, o.frames, o.fps])
  const at = useRef(o.frame)
  at.current = o.frame
  // another scene: nothing of the last one's stands
  useEffect(() => setDrawn([]), [file])
  useEffect(() => {
    setError(undefined)
    // (after a write the ranges shown stand until the host says which are still kept: play has let go of them already)
    if (!file || !windows.length || !o.can) return void setDrawn([])
    let live = true
    void (async () => {
      try {
        // what is kept already (all of it, after an undo), at once
        const { held, bytes: kept } = await ask<{ held: { window: Range; media: string }[]; bytes?: number }>({ op: "held", file, windows })
        if (!live) return
        setBytes(kept ?? 0)
        setDrawn(held.map((h) => ({ media: h.media, a: h.window[0], b: h.window[1] })))
        if (!on) return
        const have = new Set(held.map((h) => h.window[0]))
        for (const w of order(windows.filter(([a]) => !have.has(a)), at.current)) {
          if (!live) return
          const r = await ask<{ media: string; window: Range } | null>({ op: "frames", file, window: w })
          if (!live || !r) return
          setDrawn((d) => [...d.filter((x) => x.a !== r.window[0]), { media: r.media, a: r.window[0], b: r.window[1] }])
          void ask<{ bytes?: number }>({ op: "held", file, windows: [] }).then((h) => live && setBytes(h.bytes ?? 0), () => undefined)
        }
      } catch (e) {
        if (live) setError((e as Error).message)
      }
    })()
    return () => {
      live = false
    }
  }, [file, windows, o.rev, o.can, on, cleared])
  // cleared by hand: nothing is kept, and nothing is drawn again until it is turned on again
  const forget = useCallback(() => {
    if (!file) return
    setOn(false)
    try {
      localStorage.setItem(STORE, "0")
    } catch {
      // not kept: it holds for this visit
    }
    void ask({ op: "forget", file }).then(() => (setDrawn([]), setBytes(0), setCleared((n) => n + 1)), (e: Error) => setError(e.message))
  }, [file])
  const toggle = useCallback(
    () =>
      setOn((v) => {
        try {
          localStorage.setItem(STORE, v ? "0" : "1")
        } catch {
          // not kept: it holds for this visit
        }
        return !v
      }),
    [],
  )
  const ready = useMemo(() => joined(drawn.map((d): Range => [d.a, d.b])), [drawn])
  return { on, toggle, drawn, ready, have: ready.reduce((n, [a, b]) => n + b - a, 0), bytes, forget, ...(error ? { error } : {}) }
}

/** How many frames from `f` on are kept with no gap (on round the scene's end to its start, as the stage loops) */
export function readyFrom(drawn: Drawn[], f: number, total: number): number {
  let n = 0
  for (let at = f; n < total; ) {
    const d = drawn.find((x) => at >= x.a && at < x.b)
    if (!d) break
    n += d.b - at
    at = d.b >= total ? 0 : d.b
    if (at === f) break
  }
  return Math.min(n, total)
}

export interface DrawnPlay {
  /** the frame showing: the drawn film's while it plays, else the stage's */
  frame: number
  /** playing, or held on a frame that isn't drawn yet (buffering) */
  playing: boolean
  /** play reached this frame before it was drawn: the picture holds on it, saying so, until a second from it is (TL10d) */
  buffering?: number
  toggle: () => void
  seek: (frame: number) => void
  /** the drawn range playing over the stage, if one is */
  over?: Drawn
  /** the drawn film's element has its file: it goes to the frame and plays */
  begin: (v: HTMLVideoElement) => void
  /** the drawn film moved on: the frame follows it, and at the range's end the next one takes over */
  tick: (v: HTMLVideoElement) => void
}

/** Play of a scene through its drawn frames: with `on`, Play from the scene's own camera runs the kept range under
 *  the playhead over the stage (the stage held), then the next, and gives the stage its frame back on Pause and on a
 *  seek. Where play reaches a frame not kept yet while the frames are still being drawn (`drawing`), the picture holds
 *  on it and says "Buffering" until a second from it is kept (TL10d); with nothing being drawn, the stage plays on. */
export function useDrawnPlay(clock: SceneClock | null, drawn: Drawn[], on: boolean, drawing = false): DrawnPlay {
  const [mine, setMine] = useState<number | null>(null)
  const [waiting, setWaiting] = useState<number | null>(null)
  const now = useRef({ clock, drawn, mine, waiting, drawing })
  now.current = { clock, drawn, mine, waiting, drawing }
  const at = (f: number) => now.current.drawn.find((d) => f >= d.a && f < d.b)
  const usable = on && !!clock?.live && clock.timed && !clock.moved
  // let go when it can't go on: turned off, the view moved off the scene's camera, the scene written to
  const rev = clock?.rev
  useEffect(() => {
    const { clock: c, mine: f, waiting: w } = now.current
    if (w !== null) setWaiting(null)
    if (f === null) return
    c?.seek(f)
    setMine(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usable, rev])
  // held for a frame: it plays once a second from it is kept (or what is left of the scene, if less); if the drawing
  // stops first (turned off, refused, this computer short of memory), the stage plays on from it
  useEffect(() => {
    const c = now.current.clock
    if (waiting === null || !c) return
    if (readyFrom(drawn, waiting, c.frames) >= Math.min(c.fps, c.frames)) {
      setWaiting(null)
      return setMine(waiting)
    }
    if (!drawing) {
      setWaiting(null)
      c.seek(waiting)
      c.play(true)
    }
  }, [drawn, waiting, drawing])
  const over = mine === null ? undefined : drawn.find((d) => mine >= d.a && mine < d.b)
  const begin = useCallback((v: HTMLVideoElement) => {
    const { clock: c, mine: f } = now.current
    const w = f === null ? undefined : at(f)
    if (!c || !w || f === null) return
    const t = (f - w.a) / c.fps
    if (Math.abs(v.currentTime - t) > 0.05) v.currentTime = t
    void v.play().catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const tick = useCallback((v: HTMLVideoElement) => {
    const { clock: c, mine: f } = now.current
    const w = f === null ? undefined : at(f)
    if (!c || !w || f === null) return
    const to = w.a + Math.round(v.currentTime * c.fps)
    if (v.ended || to >= w.b) {
      // on to the next range (the scene's start after its end, as the stage loops), or back to the stage
      const next = w.b >= c.frames ? 0 : w.b
      if (at(next)) {
        // the same range again (a scene of one range, looping): its film from the start
        if (at(next) === w) {
          v.currentTime = (next - w.a) / c.fps
          void v.play().catch(() => undefined)
        }
        return setMine(next)
      }
      // not drawn yet: held there, saying so, while it is being drawn (TL10d); else back to the stage
      c.seek(next)
      if (now.current.drawing) {
        c.play(false)
        setWaiting(next)
      } else c.play(true)
      return setMine(null)
    }
    if (to > f) setMine(to)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const toggle = useCallback(() => {
    const { clock: c, mine: f, waiting: w, drawing: d } = now.current
    if (!c) return
    // Pause while buffering: it stays where it was held
    if (w !== null) return setWaiting(null)
    if (f !== null) {
      c.seek(f)
      return setMine(null)
    }
    // a second kept from here plays; less plays too when nothing more is coming (it hands back at its end)
    const have = readyFrom(now.current.drawn, c.frame, c.frames)
    if (!c.playing && usable && (have >= Math.min(c.fps, c.frames) || (have > 0 && !d))) {
      c.play(false)
      return setMine(c.frame)
    }
    // Play on a frame not drawn yet, while it is being drawn: held there until it is
    if (!c.playing && usable && d) {
      c.play(false)
      return setWaiting(c.frame)
    }
    c.play(!c.playing)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usable])
  const seek = useCallback((frame: number) => {
    const { clock: c, mine: f, waiting: w } = now.current
    if (f !== null) setMine(null)
    // a seek while buffering waits at the new frame instead
    if (w !== null) setWaiting(frame)
    c?.seek(frame)
  }, [])
  return { frame: mine ?? waiting ?? clock?.frame ?? 0, playing: mine !== null || waiting !== null || !!clock?.playing, ...(waiting !== null ? { buffering: waiting } : {}), toggle, seek, ...(over ? { over } : {}), begin, tick }
}

/** The drawn range playing, over the stage's picture: a player of its own for each range, as the feed's films have. */
export function DrawnFrames({ play }: { play: DrawnPlay }) {
  const v = useRef<HTMLVideoElement | null>(null)
  const media = play.over?.media
  // between the player's own time reports, the frame follows it each frame drawn
  useEffect(() => {
    if (!media) return
    let raf = requestAnimationFrame(function step() {
      if (v.current && v.current.readyState >= 2 && !v.current.paused) play.tick(v.current)
      raf = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media])
  // held on a frame not drawn yet (TL10d): the stage's picture stays, and says why it isn't moving
  if (play.buffering !== undefined)
    return (
      <span className="pointer-events-none absolute inset-0 grid place-items-center" role="status" data-testid="scene-buffering" data-frame={play.buffering}>
        <span className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
          <span className="size-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
          Buffering
        </span>
      </span>
    )
  if (!play.over || !media) return null
  return (
    <video
      key={media}
      ref={v}
      src={mediaUrl(media)}
      playsInline
      preload="auto"
      aria-hidden
      onLoadedMetadata={(e) => play.begin(e.currentTarget)}
      onCanPlay={(e) => e.currentTarget.paused && play.begin(e.currentTarget)}
      onTimeUpdate={(e) => play.tick(e.currentTarget)}
      onEnded={(e) => play.tick(e.currentTarget)}
      className="pointer-events-none absolute inset-0 size-full bg-black object-contain"
      data-testid="scene-drawn"
      data-from={play.over.a}
      data-to={play.over.b}
    />
  )
}

/** The switch beside a scene's timeline, and how much of the scene is kept. */
export function DrawnSwitch({ frames, total, fps, can }: { frames: SceneFrames; total: number; fps: number; can: boolean }) {
  const secs = (n: number) => `${(n / fps).toFixed(n % fps ? 1 : 0)} s`
  const state = !frames.on ? "Live" : frames.error ? "Couldn't draw" : frames.have >= total ? "Drawn" : can ? `Drawing ${secs(frames.have)} of ${secs(total)}` : "Waiting"
  const size = frames.bytes >= 1 << 20 ? `${(frames.bytes / (1 << 20)).toFixed(frames.bytes >= 10 << 20 ? 0 : 1)} MB` : `${Math.max(1, Math.round(frames.bytes / 1024))} KB`
  return (
    <span className="flex items-center gap-1">
      {frames.bytes > 0 && (
        <button type="button" onClick={frames.forget} title={`This scene's kept frames take ${size}. Click to clear them: the scene plays live until they are drawn again`} className="h-5 rounded-sm px-1.5 text-2xs text-ink-4 hover:bg-hover hover:text-ink" data-testid="scene-drawn-forget" data-bytes={frames.bytes}>
          {size} · clear
        </button>
      )}
    <button
      type="button"
      role="switch"
      aria-checked={frames.on}
      onClick={frames.toggle}
      title={frames.error ?? (frames.on ? "Frames are drawn ahead and kept: Play runs them at the scene's own rate from its camera. An edit draws again only what it changed. Click to play the live stage only" : "Draw this scene's frames ahead and keep them, so a heavy scene plays at its own rate. Click to turn on")}
      className={cn("flex h-5 items-center gap-1.5 rounded-sm px-1.5 text-2xs", frames.on ? "bg-selected text-ink" : "text-ink-3 hover:bg-hover hover:text-ink")}
      data-testid="scene-drawn-switch"
      data-state={state}
    >
      <span className={cn("size-1.5 rounded-full", !frames.on ? "bg-ink-3/50" : frames.error ? "bg-fail" : frames.have >= total ? "bg-pass" : "animate-pulse bg-accent")} aria-hidden />
      {state}
    </button>
    </span>
  )
}
