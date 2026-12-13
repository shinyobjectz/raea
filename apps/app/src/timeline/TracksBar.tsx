// The tracks' scroll thumb, on the right edge of their room (Shane 11-14: "how do i scroll or navigate when it gets too
// long"). The tracks' own scrollbar is hidden (it shows only during a scroll on a Mac and in raea's window), so with
// more tracks than room nothing at rest said there were more, and scrolled, nothing said how far down you were. This
// is drawn only when the tracks are more than their room, always visible then, and dragged it scrolls them. Like the
// zoom bar it listens to the tracks' scroll itself, so a scroll draws it and never the editor around it.
import { memo, type RefObject, useLayoutEffect, useRef, useState } from "react"
import { thumbOf } from "./navigate"

export const TracksBar = memo(function TracksBar({ rows, controls, top, height, content }: {
  /** the tracks' scrolling room, and its id */
  rows: RefObject<HTMLDivElement | null>
  controls: string
  /** where the room starts in the box this is drawn in, and how tall it is, px */
  top: number
  height: number
  /** the tracks' height together: read again when it changes */
  content: number
}) {
  const [s, setS] = useState({ at: 0, all: 0, shows: 0 })
  useLayoutEffect(() => {
    const el = rows.current
    if (!el) return
    const read = () => setS((was) => (was.at === el.scrollTop && was.all === el.scrollHeight && was.shows === el.clientHeight ? was : { at: el.scrollTop, all: el.scrollHeight, shows: el.clientHeight }))
    read()
    el.addEventListener("scroll", read, { passive: true })
    return () => el.removeEventListener("scroll", read)
  }, [rows, height, content])
  // a press on the thumb: where it was, and how far the tracks were scrolled then
  const held = useRef<{ y: number; at: number }>(undefined)
  if (s.all <= s.shows + 1 || height <= 0) return null
  const th = thumbOf({ left: s.at, wide: s.all, shows: s.shows }, height, 16)
  return (
    <span className="pointer-events-none absolute right-0 z-[22] w-2.5" style={{ top, height }} data-testid="timeline-tracks-bar">
      <span
        role="scrollbar"
        aria-orientation="vertical"
        aria-label="Scroll the tracks"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, s.all - s.shows)}
        aria-valuenow={Math.round(s.at)}
        aria-controls={controls}
        title="Drag to scroll up and down the tracks"
        className="pointer-events-auto absolute right-0.5 w-1.5 cursor-grab touch-none rounded-full bg-ink-4/70 transition-colors duration-150 hover:bg-ink-3 active:cursor-grabbing"
        style={{ top: th.x, height: th.w }}
        data-testid="timeline-tracks-thumb"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.stopPropagation()
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          held.current = { y: e.clientY, at: rows.current?.scrollTop ?? 0 }
        }}
        onPointerMove={(e) => {
          const g = held.current, el = rows.current
          if (g && el) el.scrollTop = g.at + ((e.clientY - g.y) * s.all) / height
        }}
        onPointerUp={() => (held.current = undefined)}
        onPointerCancel={() => (held.current = undefined)}
      />
    </span>
  )
})
