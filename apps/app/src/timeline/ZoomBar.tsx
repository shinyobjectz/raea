// The zoom bar under the tracks (Shane 11-14: "how do i scroll or navigate when it gets too long"; Premiere's zoom
// scroll bar). The bar is the whole film and its thumb the part that shows, always drawn: the strip's own scrollbar was
// hidden until a scroll on a Mac and in raea's window, so nothing said the timeline went on, where you were in it or
// how far in you were zoomed. Its middle dragged scrolls; an end dragged zooms with the other end held; a press on the
// bar brings that moment to the middle; a double-click fits; the wheel over it zooms about the middle of what shows.
// Zoomed in, the playhead is a tick on it, and when it is out of view an arrow at that end brings it back. At fit it is
// drawn faint, with no tick: there is nothing to move along, and a solid bar with the playhead on it read as a player's
// progress bar, which a click on it would seek.
// It listens to the strip's scroll itself and is drawn again only when what it shows changes, so a scroll draws the
// bar and never the editor around it, and a clip's drag doesn't draw it at all (TL13a).
import { memo, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { endDrag, type Strip, thumbOf, zoomFactor } from "./navigate"

/** an end of the thumb that zooms when dragged, px */
const END = 6

/** What the bar asks of the editor, read when it acts (the editor's own, as it is then). */
export interface ZoomBarApi {
  /** a zoom (undefined: fit) and where the strip is scrolled to at it */
  view: (zoom: number | undefined, left: number) => void
  /** zoomed by `k` about the frame `about`, kept at `x` px from the strip's left */
  zoom: (k: number, about: number, x: number) => void
  fit: () => void
  /** the playhead brought back into view, and followed again as it plays (N5) */
  reveal: () => void
  /** the person moved the view themselves: the playhead stops following it while it plays (N5) */
  take: () => void
}

export const ZoomBar = memo(function ZoomBar({ scroller, wide, shows, ppf, fit, most, time, api, className }: {
  /** the strip it scrolls */
  scroller: RefObject<HTMLDivElement | null>
  /** how wide the strip's content is, px, and how much of it shows */
  wide: number
  shows: number
  /** px a frame now, at fit, and at the most zoom */
  ppf: number
  fit: number
  most: number
  /** the playhead, in frames */
  time: number
  api: RefObject<ZoomBarApi>
  className?: string
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [barW, setBarW] = useState(0)
  const [left, setLeft] = useState(0)
  useLayoutEffect(() => {
    const el = scroller.current, b = bar.current
    if (!el || !b) return
    const scrolled = () => setLeft(el.scrollLeft)
    const sized = () => setBarW(b.clientWidth)
    scrolled()
    sized()
    el.addEventListener("scroll", scrolled, { passive: true })
    const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sized)
    ro?.observe(b)
    return () => {
      el.removeEventListener("scroll", scrolled)
      ro?.disconnect()
    }
  }, [scroller])
  // (zoomed, the strip's scroll is written after this is drawn, and one clamped to where it was sends no scroll event)
  useEffect(() => {
    const el = scroller.current
    if (el) setLeft(el.scrollLeft)
  }, [scroller, wide])
  const s: Strip = { left, wide, shows }
  const th = thumbOf(s, barW)
  // at fit there is nothing to move along: the thumb is drawn faint and the playhead's tick left out, as a solid
  // full-width bar with the playhead riding it read as a player's progress bar, and a click on it did nothing
  const fitted = wide <= shows + 1
  const x = time * ppf
  const tick = barW ? Math.min(barW, Math.max(0, (x / Math.max(1, wide)) * barW)) : 0
  const off = x < left - 0.5 ? "start" : x > left + shows + 0.5 ? "end" : undefined
  // a press held on the thumb: its middle (scrolls) or an end (zooms), where it was, and the strip then
  const held = useRef<{ part: "middle" | "start" | "end"; x: number; s: Strip; ppf: number; bar: number }>(undefined)
  const press = (part: "middle" | "start" | "end") => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { part, x: e.clientX, s, ppf, bar: barW }
    api.current.take()
  }
  // (an end's moves come here too, from the end that holds the pointer)
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const g = held.current
    const el = scroller.current
    if (!g || !el || !g.bar) return
    const dx = e.clientX - g.x
    if (g.part === "middle") return void (el.scrollLeft = g.s.left + (dx * g.s.wide) / g.bar)
    const z = endDrag(g.s, g.ppf, g.bar, g.part, dx, fit, most)
    api.current.view(z.ppf <= fit * 1.001 ? undefined : z.ppf, z.left)
  }
  const lift = () => void (held.current = undefined)
  // the wheel over the bar zooms about the middle of what shows; a sideways swipe scrolls
  const wheeled = useRef<(e: WheelEvent) => void>(undefined)
  wheeled.current = (e) => {
    const el = scroller.current
    if (!el) return
    e.preventDefault()
    api.current.take()
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return void (el.scrollLeft += e.deltaX)
    api.current.zoom(zoomFactor(e.deltaY), (el.scrollLeft + shows / 2) / ppf, shows / 2)
  }
  useEffect(() => {
    const b = bar.current
    if (!b) return
    const on = (e: WheelEvent) => wheeled.current?.(e)
    b.addEventListener("wheel", on, { passive: false })
    return () => b.removeEventListener("wheel", on)
  }, [])
  return (
    <div
      ref={bar}
      className={cn("relative h-6 touch-none select-none", className)}
      title="The whole timeline: drag the bright part to move along it, its ends to zoom. Double-click to fit."
      data-testid="timeline-zoombar"
      onPointerDown={(e) => {
        // a press on the bar, off the thumb: that moment to the middle of the view
        const el = scroller.current
        if (e.button !== 0 || !barW || !el) return
        api.current.take()
        el.scrollLeft = ((e.clientX - e.currentTarget.getBoundingClientRect().left) / barW) * wide - shows / 2
      }}
      onDoubleClick={() => api.current.fit()}
    >
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-line/60" />
      <span
        className={cn("absolute top-1/2 h-2 -translate-y-1/2 rounded-full", fitted ? "bg-line-strong/50" : "group/thumb cursor-grab bg-ink-4/70 transition-colors duration-150 hover:bg-ink-3 active:cursor-grabbing")}
        style={{ left: th.x, width: th.w }}
        data-testid="zoombar-thumb"
        data-fit={fitted || undefined}
        onPointerDown={press("middle")}
        onPointerMove={move}
        onPointerUp={lift}
        onPointerCancel={lift}
        onDoubleClick={(e) => (e.stopPropagation(), api.current.fit())}
      >
        {th.w >= 3 * END &&
          (["start", "end"] as const).map((side) => (
            <span
              key={side}
              className={cn("absolute inset-y-0 cursor-ew-resize rounded-full transition-colors duration-150 group-hover/thumb:bg-ink-2/60", side === "start" ? "left-0" : "right-0")}
              style={{ width: END }}
              title={side === "start" ? "Drag to zoom, the right edge held" : "Drag to zoom, the left edge held"}
              data-testid={`zoombar-${side}`}
              onPointerDown={press(side)}
            />
          ))}
      </span>
      {/* the playhead, zoomed in (at fit it is just above, on the tracks) */}
      {!fitted && <span className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: tick }} data-testid="zoombar-playhead" />}
      {off && (
        <button
          type="button"
          title="The playhead is out of view: bring it back, and follow it as it plays"
          aria-label="Go to the playhead"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => api.current.reveal()}
          className={cn("absolute top-1/2 grid h-4 w-5 -translate-y-1/2 place-items-center rounded-sm bg-accent shadow-[0_0_0_2px_var(--side)]", off === "start" ? "left-0" : "right-0")}
          style={{ color: "var(--accent-ink)" }}
          data-testid="zoombar-to-playhead"
          data-side={off}
        >
          {/* (an inline SVG's colour is set inline: raea's window doesn't give it a class's) */}
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden style={{ color: "var(--accent-ink)" }}>
            <path d={off === "start" ? "M7 1.5 2.5 5 7 8.5z" : "M3 1.5 7.5 5 3 8.5z"} fill="currentColor" />
          </svg>
        </button>
      )}
    </div>
  )
})
