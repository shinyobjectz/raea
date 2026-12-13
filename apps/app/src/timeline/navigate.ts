// How the timeline is moved about when it is bigger than its room (Shane 11-14: "how do i scroll or navigate when it
// gets too long"): the tracks area's own height, so many tracks scroll instead of pushing the picture away. Pure
// maths, kept out of Editor.tsx so it can be tested by itself.

/** the tracks area's least height, px: below it the panel is collapsed instead */
export const MIN_PANEL = 40
/** of the window's height: the most the tracks take on their own, and the most a person can drag them to */
const AUTO_SHARE = 0.45
const MAX_SHARE = 0.7

/** The most the tracks area can be, px, in a window `vh` tall. */
export const maxPanel = (vh: number): number => Math.round(vh * MAX_SHARE)

/** The tracks area's height, px. `content` is every track's and lane's height together; `saved` is the height the
 *  person dragged the panel to, when they have. With none, the tracks take what they need up to 45% of the window, so
 *  twenty tracks scroll instead of squeezing the picture; when they need more, the room ends halfway through a row
 *  (`rows`, each track's and lane's height in order), so the row cut in half says there are more below. Always within
 *  40 px and 70% of the window; 0 collapsed. */
export function tracksHeight(o: { content: number; saved?: number; vh: number; collapsed?: boolean; rows?: number[] }): number {
  if (o.collapsed) return 0
  const cap = Math.round(o.vh * AUTO_SHARE)
  const want = o.saved ?? (o.content > cap && o.rows?.length ? partway(o.rows, cap) : Math.min(o.content, cap))
  return Math.round(Math.min(maxPanel(o.vh), Math.max(MIN_PANEL, want)))
}

/** The most height at or under `cap` that ends halfway through a row: whole rows, then half the next. With rows so
 *  tall that not even half the first fits, `cap`. */
export function partway(rows: number[], cap: number): number {
  let top = 0, best = cap
  for (const h of rows) {
    if (top + h / 2 > cap) break
    best = top + h / 2
    top += h
  }
  return best
}

/** A wheel event, as much of it as the timeline reads. */
export interface Wheel {
  deltaX: number
  deltaY: number
  /** 0 px, 1 lines, 2 pages, as WheelEvent has it */
  deltaMode?: number
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}
export type WheelPlan = { do: "zoom"; factor: number } | { do: "time"; by: number } | { do: "tracks"; by: number } | { do: "none" }

/** a wheel's lines and pages, in px */
const px = (d: number, mode = 0) => d * (mode === 1 ? 16 : mode === 2 ? 400 : 1)

/** How much a wheel's deltaY zooms: a trackpad's many small deltas and a mouse's one big notch both come out smooth,
 *  never more than twice or half in one event. */
export const zoomFactor = (deltaY: number): number => Math.min(2, Math.max(0.5, Math.exp(-deltaY * 0.0025)))

/** What a wheel over the timeline does (TL2c). Cmd or Ctrl zooms about the pointer (a trackpad's pinch comes as a
 *  Ctrl wheel); Shift or Option scrolls through time; a sideways swipe scrolls through time; an up-and-down one scrolls
 *  the tracks when they are more than their room, else through time, so a mouse's wheel moves along a long film.
 *  `room` says what can scroll; with nothing to scroll the event is left alone ("none": not prevented), so the page
 *  scrolls as it would. */
export function wheelPlan(e: Wheel, room: { time: boolean; tracks: boolean }): WheelPlan {
  const dx = px(e.deltaX, e.deltaMode), dy = px(e.deltaY, e.deltaMode)
  if (e.ctrlKey || e.metaKey) return { do: "zoom", factor: zoomFactor(dy) }
  const along = e.shiftKey || e.altKey ? dx || dy : Math.abs(dx) > Math.abs(dy) ? dx : undefined
  if (along !== undefined) return room.time && along ? { do: "time", by: along } : { do: "none" }
  if (!dy) return { do: "none" }
  if (room.tracks) return { do: "tracks", by: dy }
  if (room.time) return { do: "time", by: dy }
  return { do: "none" }
}

/** The strip as the zoom bar draws it: how far it is scrolled, how wide it is, and how much of it shows, px. */
export interface Strip {
  left: number
  wide: number
  shows: number
}

/** The zoom bar's thumb, px along a bar `bar` px wide: the bar is the whole film and the thumb the part that shows.
 *  At least `least` px wide, so it can be held, and kept inside the bar. */
export function thumbOf(s: Strip, bar: number, least = 10): { x: number; w: number } {
  const wide = Math.max(1, s.wide)
  const w = Math.min(bar, Math.max(least, (s.shows / wide) * bar))
  return { x: Math.min(bar - w, Math.max(0, (s.left / wide) * bar)), w }
}

/** An end of the thumb dragged `dx` px (the bar `bar` px wide when it was pressed): the zoom that shows from the frame
 *  held at the other end to the one the dragged end is now over, and where the strip scrolls to at it. `ppf` is px a
 *  frame when it was pressed; the zoom stays within `fit` and `most`. */
export function endDrag(s: Strip, ppf: number, bar: number, side: "start" | "end", dx: number, fit: number, most: number): { ppf: number; left: number } {
  const perPx = s.wide / ppf / bar
  const from = s.left / ppf, to = (s.left + s.shows) / ppf
  const span = side === "end" ? to + dx * perPx - from : to - (from + dx * perPx)
  const next = Math.min(most, Math.max(fit, s.shows / Math.max(1e-6, span)))
  return side === "end" ? { ppf: next, left: from * next } : { ppf: next, left: Math.max(0, to * next - s.shows) }
}

/** Where the strip turns to as the playhead plays at `x` px into it (page scroll, as Ableton, Descript and Logic do):
 *  once it comes within `margin` of the right edge, or is left of the view, the page turns so it is 10% in from the
 *  left. One write a screen; undefined while it is in view. */
export function pageTo(x: number, left: number, shows: number, margin = 24): number | undefined {
  if (x >= left && x <= left + shows - margin) return undefined
  return Math.max(0, x - shows * 0.1)
}

/** Where the strip scrolls to bring `x` (px into it) into view when it is out of it: 25% in from the edge it went past.
 *  Undefined while it shows. */
export function reveal(x: number, left: number, shows: number): number | undefined {
  if (x >= left && x <= left + shows) return undefined
  return x < left ? Math.max(0, x - shows * 0.25) : x - shows * 0.75
}

/** how far past the least height the top edge is pulled down before the panel collapses, and how far up from
 *  collapsed before it opens again, px */
export const COLLAPSE_PAST = 24

/** The tracks area's height as its top edge is dragged `up` px from `from` (down is negative): within 40 px and `max`,
 *  or "collapse" once it is pulled 24 px under the least height. How many tracks there are has nothing to do with it
 *  (Shane 11-14: "the timelines dont expand and collapse well or its confusing how"). */
export function edgeDrag(from: number, up: number, max: number): number | "collapse" {
  const h = from + up
  if (h <= MIN_PANEL - COLLAPSE_PAST) return "collapse"
  return Math.round(Math.min(max, Math.max(MIN_PANEL, h)))
}
