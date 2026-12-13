// Dragging a chat onto a project moves it there (Shane 11-16: "i want to be able to drag a session from the session
// drop down or the top header to a project and be able to move it to another project"). A chat's line in the header's
// list of sessions, or its pill in the header, is carried to a project's mark in the rail: the mark it's over is lit
// and the chip at the pointer says where it goes. Pointer events, as the rail's own drag of projects (railDrag.tsx),
// since raea's window (Blitz) has no HTML drag and drop; the targets are the rail's marks (data-drop-project), read
// from their boxes as the pointer moves. A press that doesn't move is a click, as before.
import { createContext, useCallback, useContext, useRef, useState, type PointerEvent, type ReactNode } from "react"
import type { Act } from "@/menus/ObjectMenu"
import { TOP } from "./railDrag"

const MOVE = 5

/** No text is picked while a chat is carried: a press that moves across the page would otherwise select what it
 *  passes (it did in raea's window, the whole chat and feed lit blue). */
function noSelecting(on: boolean) {
  document.documentElement.style.userSelect = on ? "none" : ""
  if (on) window.getSelection?.()?.removeAllRanges()
}

export interface Carried {
  /** the chat's connection */
  id: string
  title: string
  /** the project it's in now: not a place to move it to */
  from: string
}
interface Drag extends Carried {
  x: number
  y: number
  /** the project under the pointer, and its name */
  over: { id: string; name: string } | null
}

type Handlers = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void
  onPointerMove: (e: PointerEvent<HTMLElement>) => void
  onPointerUp: (e: PointerEvent<HTMLElement>) => void
  onPointerCancel: () => void
  onClickCapture: (e: React.MouseEvent) => void
}
interface Ctx {
  drag: Drag | null
  /** the handlers a chat's line or pill takes, to be carried */
  handle: (c: Carried) => Handlers
  /** the projects a chat can go to, and the move itself (its menu's Move to) */
  targets: { id: string; name: string }[]
  move: (conn: string, project: string) => void
}

/** the presses a chat's handlers already took (onPointerDown) */
const claimed = new WeakSet<Event>()
const none: Handlers = { onPointerDown() {}, onPointerMove() {}, onPointerUp() {}, onPointerCancel() {}, onClickCapture() {} }
const DragCtx = createContext<Ctx>({ drag: null, handle: () => none, targets: [], move: () => {} })

export const useSessionDrag = () => useContext(DragCtx)

/** A chat's menu's Move to: every other project, by name (none outside the shell, where nothing can move it). */
export function useMoveAct(c: Carried): Act | undefined {
  const { targets, move } = useSessionDrag()
  const to = targets.filter((t) => t.id !== c.from)
  return to.length ? { label: "Move to", sub: to.map((t) => ({ id: t.id, label: t.name, run: () => move(c.id, t.id) })) } : undefined
}

/** The project under the pointer: a rail mark's id and name, not the one the chat is in. */
function under(x: number, y: number, from: string): Drag["over"] {
  for (const el of document.querySelectorAll<HTMLElement>("[data-drop-project]")) {
    const id = el.dataset.dropProject!
    if (id === TOP) continue
    const b = el.getBoundingClientRect()
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue
    return id === from ? null : { id, name: el.dataset.dropName ?? "the project" }
  }
  return null
}

export function SessionDrag({ onDrop, targets, children }: { onDrop: (conn: string, project: string) => void; targets: { id: string; name: string }[]; children: ReactNode }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const press = useRef<{ id: string; x: number; y: number; moving?: boolean } | null>(null)
  // the click that ends a drag isn't a click on the chat
  const dragged = useRef(false)
  const handle = useCallback(
    (c: Carried): Handlers => ({
      onPointerDown: (e) => {
        if (e.button !== 0) return
        // the innermost chat under the press takes it: the open pill's list is a portal inside the pill's own tree, so
        // a press on a line there bubbles on to the pill (11-18: carrying another chat's line moved the open one)
        if (claimed.has(e.nativeEvent)) return
        claimed.add(e.nativeEvent)
        dragged.current = false
        press.current = { id: c.id, x: e.clientX, y: e.clientY }
      },
      onPointerMove: (e) => {
        const at = press.current
        if (!at || at.id !== c.id) return
        if (!at.moving) {
          if (Math.hypot(e.clientX - at.x, e.clientY - at.y) < MOVE) return
          at.moving = true
          dragged.current = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
        }
        noSelecting(true)
        setDrag({ ...c, x: e.clientX, y: e.clientY, over: under(e.clientX, e.clientY, c.from) })
      },
      onPointerUp: (e) => {
        const at = press.current
        press.current = null
        if (!at?.moving) return
        noSelecting(false)
        const over = under(e.clientX, e.clientY, c.from)
        setDrag(null)
        if (over) onDrop(c.id, over.id)
      },
      onPointerCancel: () => {
        if (press.current?.moving) noSelecting(false)
        press.current = null
        setDrag(null)
      },
      onClickCapture: (e) => {
        if (!dragged.current) return
        dragged.current = false
        e.stopPropagation()
        e.preventDefault()
      },
    }),
    [onDrop],
  )
  return (
    <DragCtx.Provider value={{ drag, handle, targets, move: onDrop }}>
      {children}
      {drag && (
        // the chat carried, at the pointer, and where letting go puts it
        <div
          className="pointer-events-none fixed z-[80] flex max-w-64 items-center gap-1.5 rounded-lg border border-line-strong bg-overlay px-2 py-1 text-xs text-ink shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)]"
          style={{ left: drag.x + 14, top: drag.y + 26 }}
          data-testid="session-carried"
          data-over={drag.over?.id}
        >
          <span className="min-w-0 truncate">{drag.title}</span>
          <span className="shrink-0 text-ink-4">{drag.over ? `Move to ${drag.over.name}` : "Onto a project"}</span>
        </div>
      )}
    </DragCtx.Provider>
  )
}
