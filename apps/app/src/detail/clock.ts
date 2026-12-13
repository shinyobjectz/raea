// The detail view's clock, kept outside React state: a playing video tells the time four times a second, and as state
// in the shared context every block of the view was rendered again each time (the stage, the rail, the toolbar: one
// long page frame in fifteen while a video played). Only what shows the time reads it (useTime), so only that is
// rendered again.
import { useEffect, useState, useSyncExternalStore } from "react"
import { useDetail } from "./context"

export interface Clock {
  get: () => number
  set: (t: number) => void
  subscribe: (heard: () => void) => () => void
}

export function createClock(): Clock {
  let now = 0
  const hearers = new Set<() => void>()
  return {
    get: () => now,
    set: (t) => {
      if (t === now) return
      now = t
      for (const h of hearers) h()
    },
    subscribe: (heard) => (hearers.add(heard), () => void hearers.delete(heard)),
  }
}

/** A playing video's time at every frame the window draws, for the few small things that move with it (the timeline's
 *  playhead): `get` is the video's currentTime while it plays, undefined while it doesn't, and `subscribe` hears each
 *  change. The view's clock (above) still moves four times a second, as the video's timeupdate comes: moved at every
 *  frame, it would render the whole timeline each time; held to that, the playhead stepped a quarter second at a time
 *  and looked choppy (11-16). */
export interface Live {
  get: () => number | undefined
  subscribe: (heard: () => void) => () => void
  /** how long the page's frames are taking, in ms (the longest of late, fading): how far the picture may move on before
   *  the page hears of it again */
  gap?: () => number
}

/** The live time of `video` while `playing`: one frame callback a frame, which tells only when the time moved. */
export function useLive(video: React.RefObject<HTMLVideoElement | null> | undefined, playing: boolean): Live {
  const [s] = useState(liveStore)
  useEffect(() => {
    const v = video?.current
    if (!playing || !v || typeof requestAnimationFrame !== "function") return s.tell(undefined)
    let on = true
    let last: number | undefined
    const step = (at?: number) => {
      if (!on) return
      if (at !== undefined && last !== undefined) s.paced(at - last)
      last = at
      s.tell(v.currentTime)
      requestAnimationFrame(step)
    }
    step()
    return () => {
      on = false
      s.tell(undefined)
    }
  }, [video, playing, s])
  return s.live
}

/** A live time's store: its reading, and `tell`, which moves it and tells whoever listens when it changed. */
export function liveStore() {
  let now: number | undefined
  let gap = 0
  const hearers = new Set<() => void>()
  return {
    live: { get: () => now, subscribe: (h: () => void) => (hearers.add(h), () => void hearers.delete(h)), gap: () => gap } as Live,
    /** a page frame took `ms` */
    paced(ms: number) {
      gap = Math.max(ms, gap * 0.9)
    },
    tell(t: number | undefined) {
      if (t === now) return
      now = t
      for (const h of hearers) h()
    },
  }
}

/** A clock's time, in seconds, for the component that holds the clock itself (above the view's provider). */
export function useClockTime(clock: Clock): number {
  return useSyncExternalStore(clock.subscribe, clock.get, clock.get)
}

/** The time on the detail view's clock, in seconds: the component is rendered again when it moves. A view that only
 *  needs the time when something happens (an edit drafted from the playhead) reads `useDetail().clock.get()` then. */
export function useTime(): number {
  return useClockTime(useDetail().clock)
}
