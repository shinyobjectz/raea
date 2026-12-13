// A clip's brush on the player's picture while it is open (raea docs/timeline.feature TL7m, CapCut's Custom cutout):
// its strokes drawn where they are on the clip's picture, through its placement, the keeping ones green and the
// erasing ones red, with the brush's width as a ring under the pointer. A drag is a stroke, undone through the
// placement onto the clip as laid out (pick.ts), kept as shares of the frame when let go. A press here leaves no
// comment and doesn't play.
import { type RefObject, useState } from "react"
import { createPortal } from "react-dom"
import { brushNow, brushWith, simplify, type Stroke, useBrush } from "./strokes"
import { type Box, boxPoint, transformMatrix } from "./pick"

const KEEP = "rgb(52 211 153)", ERASE = "rgb(244 63 94)"

export function BrushOver({ video }: { video?: RefObject<HTMLVideoElement | null> }) {
  const b = useBrush()
  // the stroke being brushed, and the pointer (both on the clip's element as laid out, px)
  const [drawing, setDrawing] = useState<{ x: number; y: number }[]>()
  const [pointer, setPointer] = useState<{ x: number; y: number }>()
  const v = video?.current
  if (!b || !v?.parentElement) return null
  const host = v.parentElement
  const el = b.over ? [...host.querySelectorAll<HTMLElement>("[data-testid^='file-over-']")].find((x) => x.dataset.testid === `file-over-${b.clip}`) : v
  if (!el) return null
  const box: Box = { left: el.offsetLeft, top: el.offsetTop, w: el.offsetWidth || host.clientWidth, h: el.offsetHeight || host.clientHeight }
  const tf = el.style.transform
  const local = (x: number, y: number) => {
    const r = host.getBoundingClientRect()
    return boxPoint({ x: x - r.left, y: y - r.top }, box, tf)
  }

  const down = (ev: React.PointerEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    const from = local(ev.clientX, ev.clientY)
    if (!from) return
    let pts = [from]
    setDrawing(pts)
    const move = (p: PointerEvent) => {
      const to = local(p.clientX, p.clientY)
      if (!to) return
      pts = [...pts, to]
      setDrawing(pts)
      setPointer(to)
    }
    const up = () => {
      window.removeEventListener("pointermove", move, true)
      window.removeEventListener("pointerup", up, true)
      setDrawing(undefined)
      const now = brushNow()
      if (!now) return
      const stroke: Stroke = { ...(now.erase ? { erase: true } : {}), size: now.size, points: simplify(pts.map((p) => [p.x / box.w, p.y / box.h])) }
      brushWith({ strokes: [...now.strokes, stroke] })
    }
    window.addEventListener("pointermove", move, true)
    window.addEventListener("pointerup", up, true)
  }
  const swallow = (ev: React.SyntheticEvent) => ev.stopPropagation()

  // the strokes, in the clip's px as laid out, drawn through its placement
  const [a, bb, c, d, te, tf2] = transformMatrix(tf, box.w, box.h)
  const ox = box.left + box.w / 2 + te - a * (box.w / 2) - c * (box.h / 2), oy = box.top + box.h / 2 + tf2 - bb * (box.w / 2) - d * (box.h / 2)
  const line = (pts: { x: number; y: number }[], erase: boolean | undefined, size: number, key: string | number) => (
    <polyline
      key={key}
      // one point is a dot: a line to itself, its ends round
      points={(pts.length === 1 ? [pts[0], pts[0]] : pts).map((p) => `${p.x},${p.y}`).join(" ")}
      fill="none"
      stroke={erase ? ERASE : KEEP}
      strokeWidth={Math.max(1, size * box.w)}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
  return createPortal(
    <div
      className="pointer-events-auto absolute inset-0 z-40 cursor-none touch-none overflow-hidden"
      onPointerDown={down}
      onPointerMove={(ev) => setPointer(local(ev.clientX, ev.clientY))}
      onPointerLeave={() => setPointer(undefined)}
      onClick={swallow}
      onDoubleClick={swallow}
      title={b.erase ? "Brush over what to take out" : "Brush over what to keep"}
      data-testid="brush-over"
      data-strokes={b.strokes.length}
    >
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <g transform={`matrix(${a} ${bb} ${c} ${d} ${ox} ${oy})`}>
          {/* (one opacity for them all, so where strokes cross isn't darker) */}
          <g opacity={0.55}>
            {b.strokes.map((s, i) => line(s.points.map(([x, y]) => ({ x: x * box.w, y: y * box.h })), s.erase, s.size, i))}
            {drawing && line(drawing, b.erase, b.size, "now")}
          </g>
          {pointer && (
            <>
              <circle cx={pointer.x} cy={pointer.y} r={Math.max(1, (b.size * box.w) / 2)} fill="none" stroke="rgba(0,0,0,0.6)" strokeWidth={3} vectorEffect="non-scaling-stroke" />
              <circle cx={pointer.x} cy={pointer.y} r={Math.max(1, (b.size * box.w) / 2)} fill="none" stroke={b.erase ? ERASE : "#fff"} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            </>
          )}
        </g>
      </svg>
    </div>,
    host,
  )
}
