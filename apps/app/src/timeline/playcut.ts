// A film's edits played at once (raea docs/timeline.feature TL10a): the player keeps playing the film's own file,
// and follows the edited timeline through it: at a clip's end it goes to the next clip's frames, at a clip's speed
// it plays at that rate, and the playhead is where the timeline is, not where the file is. What is ready to play
// is what the player has buffered of the file, where the edit put it (TL10b's bar).
import { useCallback, useEffect, useRef, useState } from "react"
import type { Live } from "../detail/clock"
import { end, find, frameOf, type Frames, next, playLength, type Range, ready, showing, speedOf, type Timeline } from "./sdk"

/** What playing an edited timeline does when the player's file is at source frame `src` while clip `id` shows: the
 *  clip's timeline frame there (`at`); past its end, on into the next clip with no seek when that one goes on from
 *  the same place in the file at the same pace (`join`: a split, a trim's other side), else a seek to it (`go`), or
 *  the film's end (`end`). Just after a seek (`sought`: where it went and how many ms ago), a time that isn't there or
 *  a little on from there is from before it (`stale`: the player's last frames on their way, a timeupdate).
 *  `early` (a time heard as each frame shows): the seek, or the stop, is made while the clip's last frame shows, or as
 *  many frames before it as the picture moves on before the page is heard from again (`early`, in frames: the page's
 *  frame time at the film's rate), so the frame after it in the file, which the edit took out, is never shown; heard
 *  at the timeupdates, it is made past the end, as late as one comes. */
export type Onward = { kind: "at"; frame: number } | { kind: "join"; clip: string; frame: Frames } | { kind: "go"; frame: Frames } | { kind: "end" } | { kind: "stale" }

export function onward(t: Timeline, id: string, src: number, playing: boolean, fps: number, o: { sought?: { src: number; since: number }; early?: number } = {}): Onward | undefined {
  const c = find(t, id)?.clip
  if (!c) return undefined
  const { sought } = o
  if (sought && sought.since < 500 && (src < sought.src - 1 || src > sought.src + 2 + (sought.since / 1000) * fps * Math.max(1, speedOf(c)) * 1.5)) return { kind: "stale" }
  const f = frameOf(t, c.id, src)
  const inside = f !== undefined && f < end(c) - 0.01
  const last = inside && o.early !== undefined && f >= end(c) - 1 - Math.max(0, o.early) - 0.01
  if (inside && !last) return { kind: "at", frame: f }
  // off the clip's end (or on its last frame): on to what follows it on the timeline, or the film is over
  if (!playing) return inside ? { kind: "at", frame: f } : undefined
  const to = next(t, end(c))
  if (to === undefined) return { kind: "end" }
  const s = showing(t, to)
  // (into a clip the file goes on into, the player plays on: on the last frame, nothing is to be done yet)
  if (s && s.rate === speedOf(c) && s.rate > 0 && Math.abs(s.source - (inside ? c.in! + c.length * speedOf(c) : src)) <= 1) return inside ? { kind: "at", frame: f } : { kind: "join", clip: s.clip.id, frame: to }
  return { kind: "go", frame: to }
}

export function usePlayCut(o: { /** the film as it was read, and as it stands when it has been edited */ source: Timeline; now: Timeline | undefined; /** the player: its time in seconds, its seek, and whether it plays */ time: number; onSeek: (seconds: number) => void; playing: boolean; onToggle: () => void; video?: React.RefObject<HTMLVideoElement | null>; fps: number; /** the player's time at every frame while it plays (clock.ts useLive) */ live?: Live }) {
  const t = o.now ?? o.source
  const edited = !!o.now && o.now !== o.source
  // the clip being played and the timeline frame it is at: the file's time alone doesn't say which clip shows it
  // (a frame can be on the timeline twice, or not at all)
  const clip = useRef<string>(undefined)
  const [at, setAt] = useState<number>(0)
  const live = useRef({ t, edited, at, o })
  live.current = { t, edited, at, o }

  const go = useCallback((frame: Frames) => {
    const { t, edited, o } = live.current
    if (!edited) return o.onSeek(frame / o.fps)
    const f = Math.min(Math.max(0, frame), Math.max(0, playLength(t) - 1))
    const s = showing(t, f)
    clip.current = s?.clip.id
    setAt(f)
    if (!s) return
    const v = o.video?.current
    // a still and footage played backward are stepped here (below): the player holds while they are
    const rate = s.rate > 0 ? s.rate : 0
    if (v && Math.abs(v.playbackRate - rate) > 0.01) {
      try {
        v.playbackRate = rate
      } catch {
        // a player that can't hold at 0 is paused by its slowest instead
        v.playbackRate = 0.0625
      }
    }
    stepped.current = s.rate <= 0
    sought.current = { src: s.source, at: performance.now() }
    o.onSeek(s.source / o.fps)
  }, [])
  // the last seek made here: a time from before it heard just after (the player's last frames on their way, a
  // timeupdate) is where the file was, not where it is going
  const sought = useRef<{ src: number; at: number }>(undefined)
  // whether the clip at the playhead is one the timeline steps itself (a still, footage backward)
  const stepped = useRef(false)
  useEffect(() => {
    if (!edited || !o.playing) return
    const tick = setInterval(() => {
      if (!stepped.current) return
      const { t, at } = live.current
      const here = showing(t, Math.round(at))
      const f = Math.round(at) + 1
      if (!here || f >= end(here.clip)) {
        const to = next(t, here ? end(here.clip) : f)
        return to === undefined ? o.onToggle() : go(to)
      }
      go(f)
    }, 1000 / o.fps)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edited, o.playing, o.fps])

  // an edit made (or undone): the picture goes to what the timeline now has at the playhead
  const was = useRef(t)
  useEffect(() => {
    if (was.current === t) return
    const first = was.current === o.source && !clip.current
    was.current = t
    if (!edited) {
      clip.current = undefined
      const v = o.video?.current
      if (v && v.playbackRate !== 1) v.playbackRate = 1
      return
    }
    go(first ? Math.round(o.time * o.fps) : live.current.at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, edited])

  // the player's time moved: the playhead follows inside the clip, and at the clip's end goes on to the next. Heard at
  // every frame the window draws while it plays (o.live), not only at the four timeupdates a second: a clip's end was
  // found up to a quarter second late, its file played on past it, and the seek to the next clip went back over what
  // had just been shown (11-16)
  const stopping = useRef(false)
  useEffect(() => void (stopping.current = false), [o.playing])
  const follow = useCallback(
    (seconds: number, playing: boolean, { moves = true, render = true }: { moves?: boolean; render?: boolean } = {}) => {
      const { t, edited, o } = live.current
      if (!edited || !clip.current || stepped.current) return
      const s0 = sought.current
      const c = find(t, clip.current)?.clip
      const early = render ? undefined : ((o.live?.gap?.() ?? 0) / 1000) * o.fps * (c ? speedOf(c) : 1)
      const step = onward(t, clip.current, seconds * o.fps, playing, o.fps, { sought: s0 && { src: s0.src, since: performance.now() - s0.at }, early })
      if (step?.kind === "at") return render ? setAt(step.frame) : undefined
      if (!moves || !step || step.kind === "stale") return
      // (once: the frames heard before the pause lands would toggle it back to play)
      if (step.kind === "end") return stopping.current ? undefined : ((stopping.current = true), o.onToggle())
      if (step.kind === "join") {
        clip.current = step.clip
        return setAt(step.frame)
      }
      go(step.frame)
    },
    [go],
  )
  // the timeupdates: the playhead's frame for the view; and stopped (or with no live time), what follows a clip's end.
  // While it plays with a live time, that leads: a timeupdate heard after it is older, and read against the clip it
  // is on by then, it was off that clip's start and went on to the clip after
  useEffect(() => follow(o.time, o.playing, { moves: !(o.playing && o.live) }), [o.time, follow]) // eslint-disable-line react-hooks/exhaustive-deps
  // each frame while it plays: a clip's end found on the frame it comes (the view's frame moves at the timeupdates:
  // set at every frame it rendered the whole timeline each time)
  useEffect(() => {
    const l = o.live
    if (!edited || !o.playing || !l) return
    return l.subscribe(() => {
      const s = l.get()
      if (s !== undefined) follow(s, true, { render: false })
    })
  }, [edited, o.playing, o.live, follow])

  /** Where the playhead is on the timeline when the player's file is at `seconds` (its live time): the clip's frame
   *  there, in fractions of a frame; undefined for a clip the timeline steps itself. */
  const lastAt = useRef<number>(undefined)
  const frameAt = useCallback((seconds: number): number | undefined => {
    const { t, edited, at } = live.current
    if (!edited) return seconds * live.current.o.fps
    if (stepped.current) return at
    // (off its clip, a frame before what follows it is found: where it last was)
    const f = clip.current ? frameOf(t, clip.current, seconds * live.current.o.fps) : undefined
    if (f !== undefined) lastAt.current = f
    return f ?? lastAt.current
  }, [])

  // what the player holds of the file, as the timeline's ranges
  const [held, setHeld] = useState<Range[]>([])
  useEffect(() => {
    const v = o.video?.current
    if (!v?.buffered) return
    const read = () => {
      const src: Range[] = []
      for (let i = 0; i < v.buffered.length; i++) src.push([Math.floor(v.buffered.start(i) * o.fps), Math.ceil(v.buffered.end(i) * o.fps)])
      setHeld((h) => (JSON.stringify(h) === JSON.stringify(src) ? h : src))
    }
    read()
    v.addEventListener("progress", read)
    v.addEventListener("seeked", read)
    return () => (v.removeEventListener("progress", read), v.removeEventListener("seeked", read))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.video?.current])

  return { frame: edited ? Math.round(at) : Math.round(o.time * o.fps), go, frameAt, ready: ready(t, held), length: playLength(t) }
}
