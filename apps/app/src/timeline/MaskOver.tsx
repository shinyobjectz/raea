// A mask's outline and handles over the player's picture while its panel is open (raea docs/timeline.feature TL7i):
// drawn where the mask is on the clip's picture, through the clip's placement, the handles a constant size. A drag
// is undone through the placement onto the clip as laid out (pick.ts) and becomes the mask's numbers (maskDrag.ts):
// shown on the picture as it moves and made one edit when let go. A press here leaves no comment and doesn't play.
import type { RefObject } from "react"
import { createPortal } from "react-dom"
import { type Box, boxPoint, drawnPoint, transformMatrix } from "./pick"
import { dragMask, handleAt, handlesOf, type MaskHandle, useMaskEdit } from "./maskDrag"
import type { Mask } from "./sdk"

const TITLES: Record<MaskHandle, string> = {
  move: "Drag to move the mask",
  w: "Drag for its width",
  h: "Drag for its height",
  corner: "Drag to size it, in proportion",
  rotate: "Drag to turn it",
  feather: "Drag out to soften its edge",
  round: "Drag along to round its corners",
}
const CURSORS: Record<MaskHandle, string> = { move: "move", w: "ew-resize", h: "ns-resize", corner: "nwse-resize", rotate: "grab", feather: "ns-resize", round: "ew-resize" }

export function MaskOver({ video }: { video?: RefObject<HTMLVideoElement | null> }) {
  const e = useMaskEdit()
  const v = video?.current
  if (!e || !v?.parentElement) return null
  const host = v.parentElement
  // the clip's own picture: a project's file laid over the film, or the film's
  const el = e.over ? [...host.querySelectorAll<HTMLElement>("[data-testid^='file-over-']")].find((x) => x.dataset.testid === `file-over-${e.clip}`) : v
  if (!el) return null
  const box: Box = { left: el.offsetLeft, top: el.offsetTop, w: el.offsetWidth || host.clientWidth, h: el.offsetHeight || host.clientHeight }
  const tf = el.style.transform
  const m = e.mask
  const W = m.w * box.w, H = m.h * box.h, cx = m.x * box.w, cy = m.y * box.h, far = box.w + box.h

  const start = (h: MaskHandle) => (ev: React.PointerEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    const r = host.getBoundingClientRect()
    const local = (x: number, y: number) => boxPoint({ x: x - r.left, y: y - r.top }, box, tf)
    const from = local(ev.clientX, ev.clientY)
    if (!from) return
    const put = e.put
    let last: Partial<Mask> | undefined
    const move = (p: PointerEvent) => {
      const to = local(p.clientX, p.clientY)
      if (!to) return
      last = dragMask(m, h, from, to, box.w, box.h)
      put(last, false)
    }
    const up = () => {
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("pointerup", up, true)
      // only what moved is an edit
      if (last && Object.entries(last).some(([k, x]) => m[k as keyof Mask] !== x)) put(last, true)
      else put({}, false)
    }
    window.addEventListener("pointermove", move, true)
    window.addEventListener("pointerup", up, true)
  }
  const swallow = (ev: React.SyntheticEvent) => ev.stopPropagation()

  // the outline, in the clip's px as laid out, drawn through its placement
  const [a, b, c, d, te, tf2] = transformMatrix(tf, box.w, box.h)
  const ox = box.left + box.w / 2 + te - a * (box.w / 2) - c * (box.h / 2), oy = box.top + box.h / 2 + tf2 - b * (box.w / 2) - d * (box.h / 2)
  const line = { fill: "none", vectorEffect: "non-scaling-stroke" as const }
  const outline = (stroke: string, width: number) => {
    const s = { ...line, stroke, strokeWidth: width }
    if (m.kind === "line") return <line x1={cx - far} y1={cy} x2={cx + far} y2={cy} style={s} />
    if (m.kind === "mirror")
      return (
        <>
          <line x1={cx - far} y1={cy - H / 2} x2={cx + far} y2={cy - H / 2} style={s} />
          <line x1={cx - far} y1={cy + H / 2} x2={cx + far} y2={cy + H / 2} style={s} />
        </>
      )
    if (m.kind === "circle") return <ellipse cx={cx} cy={cy} rx={W / 2} ry={H / 2} style={s} />
    // a rectangle as it is; a heart or a star by the box it is drawn in
    return <rect x={cx - W / 2} y={cy - H / 2} width={W} height={H} rx={m.kind === "rect" ? (m.round * Math.min(W, H)) / 2 : 0} style={{ ...s, strokeDasharray: m.kind === "rect" ? undefined : "4 4" }} />
  }
  // the shape itself takes a drag to move it: a band along a line, the box of anything else
  const body = { w: m.kind === "line" || m.kind === "mirror" ? 2 * far : W, h: m.kind === "line" ? 24 : H }
  const centre = drawnPoint({ x: cx, y: cy }, box, tf)

  return createPortal(
    <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden" data-testid="mask-over" data-kind={m.kind}>
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <g transform={`matrix(${a} ${b} ${c} ${d} ${ox} ${oy})`}>
          <g transform={`rotate(${m.rotate} ${cx} ${cy})`}>
            {outline("rgba(0,0,0,0.6)", 3)}
            {outline("#fff", 1.5)}
          </g>
        </g>
      </svg>
      <div
        className="pointer-events-auto absolute"
        style={{ left: centre.x, top: centre.y, width: body.w, height: body.h, transform: `translate(-50%, -50%) matrix(${a}, ${b}, ${c}, ${d}, 0, 0) rotate(${m.rotate}deg)`, cursor: CURSORS.move }}
        title={TITLES.move}
        onPointerDown={start("move")}
        onClick={swallow}
        data-testid="mask-handle-move"
      />
      {handlesOf(m.kind)
        .filter((h) => h !== "move")
        .map((h) => {
          const p = drawnPoint(handleAt(m, h, box.w, box.h), box, tf)
          return (
            <span
              key={h}
              className={`pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${h === "rotate" ? "rounded-full bg-transparent" : h === "feather" ? "rotate-45 bg-accent" : "rounded-full bg-accent"}`}
              style={{ left: p.x, top: p.y, cursor: CURSORS[h] }}
              title={TITLES[h]}
              onPointerDown={start(h)}
              onClick={swallow}
              data-testid={`mask-handle-${h}`}
            />
          )
        })}
    </div>,
    host,
  )
}
