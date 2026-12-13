import { useRef, useState, type ComponentProps, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "@/lib/cn"
import { useSettings } from "@/settings/store"

/** A side panel's width: the person's, kept in settings by panel id, within min..max. While its edge is dragged the width
 *  lives here and is saved once, on release. */
export function usePanelWidth(id: string, initial: number, min: number, max: number) {
  const { settings, set } = useSettings()
  const [dragging, setDragging] = useState<number | null>(null)
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)))
  const width = dragging ?? clamp(settings.widths[id] ?? initial)
  const save = (w: number | null) => {
    const next = { ...settings.widths }
    if (w === null) delete next[id]
    else next[id] = clamp(w)
    set("widths", next)
  }
  return { width, min, max, initial, clamp, setDragging, save }
}

/** A panel's height (the timeline's tracks area), the person's, kept in settings by panel id: undefined until they
 *  drag its edge, so the panel sizes itself. While the edge is dragged the height lives here and is saved once, on
 *  release, as a side panel's width is. */
export function usePanelHeight(id: string) {
  const { settings, set } = useSettings()
  const [dragging, setDragging] = useState<number | null>(null)
  const saved = settings.heights?.[id]
  const save = (h: number | null) => {
    const next = { ...settings.heights }
    if (h === null) delete next[id]
    else next[id] = Math.round(h)
    set("heights", next)
  }
  return { height: dragging ?? saved, saved, dragging: dragging !== null, setDragging, save }
}

type Panel = ReturnType<typeof usePanelWidth>

/** A side panel that keeps the person's width and has its drag handle on its inner edge (`edge`: "left" for a panel
 *  on the right of the window, "right" for one on the left). An <aside>; its own classes set everything but the width. */
export function SidePanel({ id, width, min, max, edge, label, className, style, children, ...rest }: { id: string; width: number; min: number; max: number; edge: "left" | "right"; label: string } & ComponentProps<"aside">) {
  const panel = usePanelWidth(id, width, min, max)
  return (
    <aside {...rest} style={{ ...style, width: panel.width }} className={cn("relative", className)}>
      <ResizeEdge panel={panel} side={edge} label={label} />
      {children}
    </aside>
  )
}

/** A side panel's contents where there is no room beside the work for a panel of its own (the shell's panel, shell2):
 *  it takes the whole body, and has no width or handle. The same props as SidePanel, so one or the other is drawn. */
export function FillPanel({ id: _id, width: _w, min: _min, max: _max, edge: _edge, label: _label, className, children, ...rest }: { id: string; width: number; min: number; max: number; edge: "left" | "right"; label: string } & ComponentProps<"aside">) {
  return (
    <aside {...rest} className={cn("relative", className)}>
      {children}
    </aside>
  )
}

/** The drag handle on a side panel's inner edge (`side`: which edge of the panel it is on). The panel needs `relative`.
 *  Drag to resize, double-click for the panel's own width, arrow keys when focused. Every side panel has one (Shane
 *  11-10: "all side panels of any kind allow for resize handles"); `className` hides it where the panel isn't at the
 *  side (a narrow window that stacks it, as `max-lg:hidden`). */
export function ResizeEdge({ panel, side, label, className }: { panel: Panel; side: "left" | "right"; label: string; className?: string }) {
  const start = useRef<{ x: number; w: number } | null>(null)
  const sign = side === "right" ? 1 : -1
  const step = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === "ArrowRight" ? 16 : e.key === "ArrowLeft" ? -16 : 0
    if (!d) return
    e.preventDefault()
    panel.save(panel.width + d * sign)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={panel.width}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      tabIndex={0}
      data-testid={`resize-${label.toLowerCase().replace(/\W+/g, "-")}`}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, w: panel.width }
        panel.setDragging(panel.width)
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        panel.setDragging(panel.clamp(start.current.w + (e.clientX - start.current.x) * sign))
      }}
      onPointerUp={(e) => {
        if (!start.current) return
        panel.save(start.current.w + (e.clientX - start.current.x) * sign)
        start.current = null
        panel.setDragging(null)
      }}
      onDoubleClick={() => panel.save(null)}
      onKeyDown={step}
      className={cn(
        "group/edge absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none outline-none select-none",
        side === "right" ? "-right-1" : "-left-1",
        className,
      )}
    >
      <div className="mx-auto h-full w-px bg-transparent transition-colors duration-150 group-hover/edge:bg-line-strong group-focus-visible/edge:bg-accent group-active/edge:bg-accent" />
    </div>
  )
}
