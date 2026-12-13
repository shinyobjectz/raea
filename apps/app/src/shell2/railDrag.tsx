// Dragging a project in the rail (Shane 11-15: "make sure dnd of projects works in rail"; 11-09: "easy to swap and dnd
// the folders"): dropped on another project's mark it goes inside it; dropped on the gap above or below a mark it goes
// there, beside it; dropped on "to the top" (shown while a project inside another is carried) it goes back on top.
// Pointer events, not HTML drag and drop, since raea's window (Blitz) has the one but not the other; what's under the
// pointer is read from the drop targets' boxes as it moves. A press that doesn't move is a click, as before.
import { createContext, useCallback, useContext, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { Mark } from "@/ui/Mark"
import type { Mark as MarkT } from "@/model/types"

/** The "to the top" target's id. */
export const TOP = "__top"
const MOVE = 5
/** how much of a mark's height, at its top and its bottom, means beside it rather than inside it */
const EDGE = 0.28

export type Where = "inside" | "before" | "after" | "top"
export type Over = { id: string; where: Where }
interface Drag {
  id: string
  name: string
  mark?: MarkT
  /** it's inside another project (so "to the top" is offered) */
  nested: boolean
  x: number
  y: number
  over: Over | null
}

interface Ctx {
  drag: Drag | null
  /** the handlers a project's place in the rail takes, to be dragged */
  handle: (p: { id: string; name: string; mark?: MarkT; nested: boolean }) => {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: () => void
    onClickCapture: (e: React.MouseEvent) => void
  }
}

const none = { onPointerDown() {}, onPointerMove() {}, onPointerUp() {}, onPointerCancel() {}, onClickCapture() {} }
const DragCtx = createContext<Ctx>({ drag: null, handle: () => none })

export const useRailDrag = () => useContext(DragCtx)

/** What's under the pointer: a target's id, and where on it (its top or bottom edge: beside it; its middle: inside). */
function under(x: number, y: number, self: string): Over | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-drop-project]")) {
    const id = el.dataset.dropProject!
    const b = el.getBoundingClientRect()
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue
    if (id === TOP) return { id, where: "top" }
    if (id === self) return null
    const at = (y - b.top) / Math.max(1, b.height)
    return { id, where: at < EDGE ? "before" : at > 1 - EDGE ? "after" : "inside" }
  }
  return null
}

export function RailDrag({ onDrop, children }: { onDrop: (id: string, over: Over) => void; children: ReactNode }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const press = useRef<{ id: string; x: number; y: number; moving?: boolean } | null>(null)
  // the click that ends a drag isn't a click on the project
  const dragged = useRef(false)
  const handle = useCallback(
    (p: { id: string; name: string; mark?: MarkT; nested: boolean }) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return
        dragged.current = false
        press.current = { id: p.id, x: e.clientX, y: e.clientY }
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const at = press.current
        if (!at || at.id !== p.id) return
        if (!at.moving) {
          if (Math.hypot(e.clientX - at.x, e.clientY - at.y) < MOVE) return
          at.moving = true
          dragged.current = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
        }
        setDrag({ ...p, x: e.clientX, y: e.clientY, over: under(e.clientX, e.clientY, p.id) })
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const at = press.current
        press.current = null
        if (!at?.moving) return
        const over = under(e.clientX, e.clientY, p.id)
        setDrag(null)
        if (over) onDrop(p.id, over)
      },
      onPointerCancel: () => {
        press.current = null
        setDrag(null)
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (!dragged.current) return
        dragged.current = false
        e.stopPropagation()
        e.preventDefault()
      },
    }),
    [onDrop],
  )
  const words = (o: Over | null) => (!o ? "" : o.where === "top" ? "To the top" : o.where === "inside" ? "Inside" : "Here")
  return (
    <DragCtx.Provider value={{ drag, handle }}>
      {children}
      {drag && (
        // the project carried, at the pointer, and what letting go does
        <div className="pointer-events-none fixed z-[80] flex items-center gap-1.5 rounded-lg border border-line-strong bg-overlay py-1 pr-2 pl-1 text-xs text-ink shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)]" style={{ left: drag.x + 10, top: drag.y + 6 }} data-testid="project-drag">
          <Mark mark={drag.mark} name={drag.name} size={18} className="rounded-md" />
          <span className="max-w-40 truncate">{drag.name}</span>
          {drag.over && <span className="text-ink-4">{words(drag.over)}</span>}
        </div>
      )}
    </DragCtx.Provider>
  )
}
