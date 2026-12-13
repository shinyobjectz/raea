// Pointing at the stage wherever it is shown (raea docs/preview.feature PV4d): while the engine's stage is the picture
// (the composition editor's Live, a game), hover outlines what's under the pointer and a click shows what it is, a 3D
// part or an element, without taking the pointer from whatever else the picture does with it. The outline and the
// card are drawn over the stage's <img data-raea-stage>, found on the page.
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { portalRoot } from "@/ui/portal"
import { engine } from "@/compositions/live"
import { Selected } from "./Selected"
import type { Picked } from "./stage"

interface Box {
  left: number
  top: number
  width: number
  height: number
  /** the stage's own right and bottom edges on the page: the card stays over the picture */
  right?: number
  bottom?: number
}

const within = (r: DOMRect, p: [number, number, number, number], [w, h]: [number, number]): Box => ({ left: r.left + (p[0] / w) * r.width, top: r.top + (p[1] / h) * r.height, width: (p[2] / w) * r.width, height: (p[3] / h) * r.height, right: r.left + r.width, bottom: r.top + r.height })

/** `size`: the stage's size, as it was shown at (stage.show's w and h). */
export function LivePick({ size }: { size: [number, number] }) {
  const [hover, setHover] = useState<{ p: Picked; box: Box } | null>(null)
  const [picked, setPicked] = useState<{ p: Picked; box: Box } | null>(null)
  // the file the stage shows, read when something is picked: the card changes its code and the stage opens it again
  const [shown, setShown] = useState<string | null>(null)
  const reopen = () => {
    const e = engine()
    if (!e || !shown) return
    void e.call<{ frame: number; playing: boolean }>("stage.status").then((st) =>
      e
        .call("stage.show", { src: shown, w, h })
        .then(() => e.call("stage.play", { on: st.playing }))
        .then(() => e.call("stage.seek", { frame: Math.max(0, st.frame) }))
        .catch(() => {}),
    )
  }
  const asked = useRef(0)
  const [w, h] = size

  useEffect(() => {
    const e = engine()
    if (!e) return
    const on = (ev: PointerEvent): { x: number; y: number; r: DOMRect } | null => {
      const img = document.querySelector("img[data-raea-stage]")
      const r = img?.getBoundingClientRect()
      // its edges from its left, top and size: raea's window gives a box no right or bottom
      if (!r || !r.width || ev.clientX < r.left || ev.clientX > r.left + r.width || ev.clientY < r.top || ev.clientY > r.top + r.height) return null
      return { x: ((ev.clientX - r.left) / r.width) * w, y: ((ev.clientY - r.top) / r.height) * h, r }
    }
    const ask = (at: { x: number; y: number; r: DOMRect }, to: (v: { p: Picked; box: Box } | null) => void) =>
      e.call<Picked | null>("stage.pick", { x: at.x, y: at.y }).then(
        (p) => to(p?.stage ? { p, box: within(at.r, p.stage, [w, h]) } : null),
        () => {},
      )
    const move = (ev: PointerEvent) => {
      const at = on(ev)
      if (!at) return setHover(null)
      const now = Date.now()
      if (now - asked.current < 80) return
      asked.current = now
      void ask(at, setHover)
    }
    const down = (ev: PointerEvent) => {
      // the card's own clicks are its own
      if ((ev.target as Element | null)?.closest?.("[data-live-pick-card]")) return
      const at = on(ev)
      if (at) {
        void ask(at, setPicked)
        void e.call<{ showing: string | null }>("stage.status").then((st) => setShown(st.showing), () => {})
      }
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerdown", down)
    return () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerdown", down))
  }, [w, h])

  const name = (p: Picked) => p.name || (typeof p.props?.name === "string" ? p.props.name : "") || p.text?.slice(0, 32) || p.owner.split(" ")[0] || p.kind
  // drawn on the page's top layer: inside the editor's pane a fixed box is placed from the pane's corner, not the
  // window's (the card sat a sidebar's width to the right of its part and was cut by the pane's edge)
  return createPortal(
    <>
      {hover && hover.p.key !== picked?.p.key && (
        <span className="pointer-events-none fixed z-40 rounded-[3px] ring-1 ring-accent/70" style={{ left: hover.box.left, top: hover.box.top, width: hover.box.width, height: hover.box.height }} data-testid="live-hover">
          <span className="absolute bottom-full left-0 mb-0.5 max-w-48 truncate rounded-sm bg-accent px-1 text-[10px] leading-4 text-white">{name(hover.p)}</span>
        </span>
      )}
      {picked && (
        <div data-live-pick-card className="fixed z-40 w-72 overflow-hidden rounded-lg border border-line bg-overlay shadow-lg" style={{ left: Math.max(8, Math.min(picked.box.left + picked.box.width + 8, (picked.box.right ?? Infinity) - 296)), top: Math.max(56, Math.min(picked.box.top, (picked.box.bottom ?? Infinity) - 320)) }} data-testid="live-picked">
          <Selected picked={picked.p} onClose={() => setPicked(null)} float edit={shown ? { shown, onWrote: reopen } : undefined} />
        </div>
      )}
    </>,
    portalRoot() ?? document.body,
  )
}
