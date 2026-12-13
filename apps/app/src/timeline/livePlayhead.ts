// The timeline's playhead moved with the picture (11-16): while the film plays, at every frame the window draws, from
// the player's live time (clock.ts Live); stopped, at the timeline's own `time`. Its place is set on its elements
// here and never through React's style, so the view's four renders a second (the clock's timeupdates) can't put it
// back a quarter second for a frame, and a frame of play renders nothing.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react"
import type { Live } from "../detail/clock"
import type { Frames } from "./sdk"

/** Where the playhead is drawn, in frames: the live place while it plays and has one, else `time`. */
export const playheadAt = (time: Frames, playing: boolean, live: Live | undefined): Frames => {
  const l = playing ? live?.get() : undefined
  return l === undefined ? time : l
}

/** Refs for the playhead's line (its `left`) and the collapsed scrubber's played part (its `width`), kept at the
 *  playhead's place, `ppf` pixels a frame. */
export function useLivePlayhead(o: { time: Frames; ppf: number; playing: boolean; live?: Live }) {
  const line = useRef<HTMLSpanElement>(null)
  const played = useRef<HTMLSpanElement>(null)
  const now = useRef(o)
  now.current = o
  const place = useCallback(() => {
    const { time, ppf, playing, live } = now.current
    const x = `${playheadAt(time, playing, live) * ppf}px`
    if (line.current && line.current.style.left !== x) line.current.style.left = x
    if (played.current && played.current.style.width !== x) played.current.style.width = x
  }, [])
  // (each render: the elements may be new, the collapsed scrubber's comes and goes)
  useLayoutEffect(place)
  useEffect(() => {
    if (!o.playing || !o.live) return
    return o.live.subscribe(place)
  }, [o.playing, o.live, place])
  return { line, played }
}
