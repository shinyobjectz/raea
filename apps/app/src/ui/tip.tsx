// The app's tooltip (Shane 11-12: "I'd prefer if tooltips were always contextually aware of the cursor: they show up
// next to the cursor and track as you move, after holding for a beat on hover"). Held over a thing for half a second,
// its words appear just below and right of the pointer and follow it while it stays on the thing; near the window's
// edge they flip to the other side of the pointer. Once one has shown, the next shows at once for a moment, so going
// along a row of buttons reads them without waiting each time. A press, a scroll or Esc puts it away. Reached by the
// keyboard, it stands beside the thing instead (its `side`), since there's no pointer to follow.
import { Slot } from "radix-ui"
import { type FocusEvent, type PointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/cn"

/** how long the pointer holds still on a thing before its tooltip shows, ms */
export const HOLD = 500
/** the tooltip's offset from the pointer's tip, px: right of it and below the cursor's arrow */
const OFF = { x: 12, y: 20 }
const EDGE = 8
// after one closes, the next opens at once until then (ms since the epoch)
let warmUntil = 0

type Side = "top" | "bottom" | "left" | "right"
type Anchor = { kind: "pointer"; x: number; y: number } | { kind: "focus"; rect: DOMRect }

/** where the box goes for an anchor, kept inside the window */
export function place(a: Anchor, w: number, h: number, side: Side, vw: number, vh: number): { left: number; top: number } {
  if (a.kind === "pointer") {
    const left = a.x + OFF.x + w > vw - EDGE ? a.x - OFF.x - w : a.x + OFF.x
    const top = a.y + OFF.y + h > vh - EDGE ? a.y - 8 - h : a.y + OFF.y
    return { left: Math.max(EDGE, left), top: Math.max(EDGE, top) }
  }
  const r = a.rect
  const at = {
    top: { left: r.left + r.width / 2 - w / 2, top: r.top - 6 - h },
    bottom: { left: r.left + r.width / 2 - w / 2, top: r.bottom + 6 },
    left: { left: r.left - 6 - w, top: r.top + r.height / 2 - h / 2 },
    right: { left: r.right + 6, top: r.top + r.height / 2 - h / 2 },
  }[side]
  return { left: Math.min(vw - EDGE - w, Math.max(EDGE, at.left)), top: Math.min(vh - EDGE - h, Math.max(EDGE, at.top)) }
}

export function Tip({ label, children, side = "top" }: { label: ReactNode; children: ReactNode; side?: Side }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const last = useRef({ x: 0, y: 0 })
  const id = useId()
  const open = anchor !== null

  const hide = () => {
    clearTimeout(timer.current)
    if (open) warmUntil = Date.now() + 600
    setAnchor(null)
    setPos(null)
  }
  const onEnter = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return
    last.current = { x: e.clientX, y: e.clientY }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnchor({ kind: "pointer", ...last.current }), Date.now() < warmUntil ? 0 : HOLD)
  }
  const onMove = (e: PointerEvent<HTMLElement>) => {
    last.current = { x: e.clientX, y: e.clientY }
    if (anchor?.kind === "pointer") setAnchor({ kind: "pointer", ...last.current })
  }
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    // only a keyboard's focus: a click focuses too, and the pointer's own tooltip is the one for that
    if (!e.currentTarget.matches?.(":focus-visible")) return
    setAnchor({ kind: "focus", rect: e.currentTarget.getBoundingClientRect() })
  }

  useLayoutEffect(() => {
    const el = box.current
    if (!anchor || !el) return
    const r = el.getBoundingClientRect()
    setPos(place(anchor, r.width, r.height, side, window.innerWidth, window.innerHeight))
  }, [anchor, side, label])

  useEffect(() => {
    if (!open) return
    const away = () => hide()
    const esc = (e: KeyboardEvent) => e.key === "Escape" && hide()
    window.addEventListener("wheel", away, { passive: true })
    window.addEventListener("scroll", away, true)
    window.addEventListener("keydown", esc)
    return () => {
      window.removeEventListener("wheel", away)
      window.removeEventListener("scroll", away, true)
      window.removeEventListener("keydown", esc)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hide reads only refs and setters
  }, [open])
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <>
      <Slot.Root onPointerEnter={onEnter} onPointerMove={onMove} onPointerLeave={hide} onPointerDown={hide} onFocus={onFocus} onBlur={hide} aria-describedby={open ? id : undefined}>
        {children}
      </Slot.Root>
      {open &&
        createPortal(
          <div
            ref={box}
            id={id}
            role="tooltip"
            className={cn(
              "pointer-events-none fixed z-[70] max-w-72 rounded-md border border-line-strong bg-overlay px-2 py-1 text-xs text-ink-2 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)]",
              pos ? "opacity-100" : "opacity-0",
            )}
            style={pos ?? { left: 0, top: 0 }}
          >
            {label}
          </div>,
          document.body,
        )}
    </>
  )
}
