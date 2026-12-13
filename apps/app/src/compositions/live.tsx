// The composition played live in the editor (docs/editing.feature, E4a): in the raea app, the engine's stage draws the
// working version itself, as a game plays on the feed's stage (engine/page/stage), so a change shows on the next
// frame it's saved, with no render between. The stage opens the working file again each time the sitting saves it
// and goes back to the frame it was on. In Chrome there's no stage: the render (and its drafts) play as before.
import { useCallback, useEffect, useRef, useState } from "react"

interface StageStatus {
  showing: string | null
  frame: number
  playing: boolean
  fps: number
  error: string | null
}

/** The engine's host calls, where the app runs in raea (blitz/entry.tsx sets it); absent in Chrome. */
export const engine = () => (globalThis as { __raea_engine?: { call: <T>(name: string, args?: unknown) => Promise<T> } }).__raea_engine

export interface Live {
  /** the stage shows the composition (the person turned it on and the app has a stage) */
  on: boolean
  /** the engine can play live here */
  can: boolean
  toggle: () => void
  playing: boolean
  frame: number
  error: string | null
  play: (on: boolean) => void
  /** to a moment, in seconds */
  seek: (t: number) => void
}

/** `file` (the working version, else the version open) on the stage at w x h while live is on; `saved` changes each
 *  time the sitting writes it, which opens it again at the same frame. `onTime` follows the stage's clock. */
export function useLive(file: string | undefined, saved: unknown, size: [number, number], fps: number, onTime: (t: number) => void): Live {
  const can = !!engine()
  const [on, setOn] = useState(false)
  const [status, setStatus] = useState<StageStatus | null>(null)
  const last = useRef({ frame: 0, playing: false })
  if (status) last.current = { frame: Math.max(0, status.frame), playing: status.playing }
  const time = useRef(onTime)
  time.current = onTime

  useEffect(() => {
    const e = engine()
    if (!e || !on || !file) return
    let up = true
    const { frame, playing } = last.current
    e.call("stage.show", { src: file, w: size[0], h: size[1] })
      // an engine older than stage.seek opens it at the start rather than failing
      .then(() => e.call("stage.seek", { frame }).catch(() => {}))
      .then(() => (playing ? undefined : e.call("stage.play", { on: false })))
      .catch((err: Error) => up && setStatus((s) => ({ ...(s ?? { showing: null, frame, playing: false, fps }), error: err.message || String(err) })))
    return () => {
      up = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, file, saved, size[0], size[1]])

  useEffect(() => {
    const e = engine()
    if (!e || !on) return
    let up = true
    const read = setInterval(() => {
      e.call<StageStatus>("stage.status").then(
        (s) => {
          if (!up) return
          setStatus(s)
          if (s.showing) time.current(Math.max(0, s.frame) / (s.fps || fps))
        },
        () => {},
      )
    }, 100)
    return () => {
      up = false
      clearInterval(read)
      e.call("stage.show", { src: null }).catch(() => {})
    }
  }, [on, fps])

  const play = useCallback((p: boolean) => void engine()?.call("stage.play", { on: p }).catch(() => {}), [])
  const seek = useCallback((t: number) => void engine()?.call("stage.seek", { frame: Math.round(t * fps) }).catch(() => {}), [fps])
  const toggle = useCallback(() => setOn((x) => !x), [])
  return { on: on && can, can, toggle, playing: !!status?.playing, frame: status?.frame ?? 0, error: status?.error ?? null, play, seek }
}

/** The stage's picture, in place of the render's video while live is on. */
export function LiveStage({ error }: { error: string | null }) {
  return error ? (
    <div className="grid size-full place-items-center bg-black px-8 text-center text-sm text-fail" data-testid="live-stage">
      {error}
    </div>
  ) : (
    <img data-raea-stage="" data-testid="live-stage" alt="" className="size-full bg-black object-contain" />
  )
}
