// The timeline's top edge (Shane 11-14: "the timelines dont expand and collapse well or its confusing how"). Dragged,
// it sets the tracks area's height and nothing else: never the tracks' own heights, and never an edit, so it isn't in
// undo or Send. Pulled 24 px under the least height it collapses; dragged 24 px up from collapsed it opens at the least
// height and goes on resizing. A double-click, Enter or Space collapses or opens it. A grip shows on it at rest, so it
// can be found, and lights up under the pointer, with the focus and while it is held.
import { type KeyboardEvent, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { COLLAPSE_PAST, edgeDrag, MIN_PANEL } from "./navigate"

/** the arrow keys' step, px; with Shift held, four of them */
const STEP = 16

export function PanelEdge({ height, max, collapsed, onLive, onSave, onCollapse }: {
  /** the tracks area's height now, px (0 collapsed) */
  height: number
  /** the most it can be, px */
  max: number
  collapsed: boolean
  /** the height while the edge is held (null: let go) */
  onLive: (h: number | null) => void
  /** the height it was let go at: the person's from now on */
  onSave: (h: number) => void
  onCollapse: (v: boolean) => void
}) {
  // the press: where it was (moved on when the panel collapses or opens mid-drag), the height then, the height when it
  // was pressed, whether the panel is collapsed now (known here at once, not when the editor next draws), and the
  // height last shown
  const held = useRef<{ y: number; from: number; start: number; shut: boolean; now?: number }>(undefined)
  const [holding, setHolding] = useState(false)
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = (e.shiftKey ? 4 : 1) * STEP
    const to = e.key === "ArrowUp" ? height + step : e.key === "ArrowDown" ? height - step : e.key === "Home" ? MIN_PANEL : e.key === "End" ? max : undefined
    if (e.key === "Enter" || e.key === " ") onCollapse(!collapsed)
    else if (to === undefined) return
    // (collapsed, ↑ opens it as it was)
    else if (collapsed) {
      if (e.key === "ArrowUp") onCollapse(false)
    } else onSave(Math.min(max, Math.max(MIN_PANEL, to)))
    // (its keys are its own: not the timeline's, whose ↑ goes to the cut before, nor the player's Space)
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the timeline"
      aria-valuenow={height}
      aria-valuemin={MIN_PANEL}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize the timeline, or down to put it away. Double-click to collapse it to its scrubber or bring it back."
      className="group/edge absolute inset-x-0 -top-2.5 z-30 flex h-2.5 cursor-ns-resize touch-none items-center justify-center outline-none"
      data-testid="timeline-resize"
      data-keys="own"
      data-held={holding || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const from = collapsed ? 0 : height
        held.current = { y: e.clientY, from, start: from, shut: collapsed }
        setHolding(true)
      }}
      onPointerMove={(e) => {
        const g = held.current
        if (!g) return
        const up = g.y - e.clientY
        if (g.shut) {
          if (up < COLLAPSE_PAST) return
          // up from collapsed: open at the least height, and go on from there
          Object.assign(g, { y: e.clientY, from: MIN_PANEL, shut: false, now: MIN_PANEL })
          onLive(MIN_PANEL)
          return onCollapse(false)
        }
        const h = edgeDrag(g.from, up, max)
        if (h === "collapse") {
          Object.assign(g, { y: e.clientY, from: 0, shut: true, now: undefined })
          onLive(null)
          return onCollapse(true)
        }
        g.now = h
        onLive(h)
      }}
      onPointerUp={() => {
        const g = held.current
        held.current = undefined
        setHolding(false)
        onLive(null)
        // (let go collapsed, the height it had is kept for when it opens)
        if (g && !g.shut && g.now !== undefined && g.now !== g.start) onSave(g.now)
      }}
      onPointerCancel={() => {
        held.current = undefined
        setHolding(false)
        onLive(null)
      }}
      onDoubleClick={() => onCollapse(!collapsed)}
      onKeyDown={key}
    >
      <span className={cn("h-1 w-8 rounded-full bg-ink-4 opacity-60 transition-[opacity,background-color] duration-150 group-hover/edge:bg-accent group-hover/edge:opacity-100 group-focus-visible/edge:bg-accent group-focus-visible/edge:opacity-100", holding && "bg-accent opacity-100")} data-testid="timeline-grip" />
    </div>
  )
}
