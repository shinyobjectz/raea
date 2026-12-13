// An item's labels drawn beside its picture, never on it, and pointing in when looked at (raea docs/callouts.feature
// CO3, CO4): each tag stands in the stage's margin on the side nearer the place it names; hovering one (or the place
// itself) draws its armature out to the place and marks the place's corners; a tag with a paragraph opens it in the
// margin. The geometry is detail/callouts.ts; the views give the picture's rect and, for a scene, where its parts are.
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { cn } from "@/lib/cn"
import { useTime } from "../clock"
import { boxOf, inTime, type Label } from "@/model/labels"
import { armature, MARGIN, MIN_ROOM, NO_INSET, onStage, partial, pathOf, placeTags, roomOf, TAG_H, under, type Inset, type Px, type Rect } from "../callouts"

type Box = [number, number, number, number]

/** The picture's rect in its stage, in stage pixels, and the stage's size: measured from the element the picture is
 *  drawn in (an <img>, a <video>, the scene's canvas), framed `object-contain` at `aspect`, again whenever either
 *  resizes and whenever `deps` change (a pan, a zoom). Null until both are laid out. */
export function usePictureRect(
  stage: React.RefObject<HTMLElement | null>,
  picture: () => HTMLElement | null | undefined,
  aspect: number | undefined,
  deps: unknown[],
) {
  const [at, setAt] = useState<{ pic: Rect; w: number; h: number } | null>(null)
  // the picture has landed once (its first settling done): until then the tags wait, unseen, rather than jump
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const s = stage.current
    const p = picture()
    if (!s || !p) return
    const read = () => {
      const sr = s.getBoundingClientRect()
      const pr = p.getBoundingClientRect()
      if (!sr.width || !pr.width) return
      const box = {
        x: pr.left - sr.left,
        y: pr.top - sr.top,
        w: pr.width,
        h: pr.height,
      }
      // the picture inside its box as object-contain draws it (a still's or a film's own shape)
      const a = aspect && aspect > 0 ? aspect : box.w / box.h
      const pic =
        box.w / box.h > a
          ? {
              x: box.x + (box.w - box.h * a) / 2,
              y: box.y,
              w: box.h * a,
              h: box.h,
            }
          : {
              x: box.x,
              y: box.y + (box.h - box.w / a) / 2,
              w: box.w,
              h: box.w / a,
            }
      setAt((o) =>
        o &&
        o.w === sr.width &&
        o.h === sr.height &&
        Math.abs(o.pic.x - pic.x) < 0.5 &&
        Math.abs(o.pic.y - pic.y) < 0.5 &&
        Math.abs(o.pic.w - pic.w) < 0.5 &&
        Math.abs(o.pic.h - pic.h) < 0.5
          ? o
          : { pic, w: sr.width, h: sr.height },
      )
    }
    // read each frame until it holds still: the item opens with its picture flying in from its card (a shared layout
    // transition, which moves it by transform, so no resize says when it lands), and raea's window lays out after the
    // effect. A resize starts it again. (11-18: measured once, the tags stood where the card had been)
    let f = 0
    let still = 0
    let last = ""
    let frames = 0
    const settle = () => {
      cancelAnimationFrame(f)
      still = 0
      frames = 0
      const step = () => {
        read()
        const r = p.getBoundingClientRect()
        const sig = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`
        still = sig === last ? still + 1 : 0
        last = sig
        // still for 6 frames, or 2 s at most
        if (still < 6 && ++frames < 120) f = requestAnimationFrame(step)
        else setSettled(true)
      }
      step()
    }
    settle()
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(settle)
    ro?.observe(s)
    ro?.observe(p)
    return () => {
      cancelAnimationFrame(f)
      ro?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, aspect, ...deps])
  return at && { ...at, settled }
}

export function Callouts({
  labels,
  pic,
  w,
  h,
  places,
  time,
  onPoint,
  hoverAt,
  inset = NO_INSET,
}: {
  labels: Label[]
  pic: Rect
  /** the stage's size */
  w: number
  h: number
  /** where each label's place is drawn, stage pixels (a scene's parts, located): by default its box on the picture */
  places?: (Box | null)[]
  /** a film's playhead, seconds: labels out of their time fade (CO3b) */
  time?: number
  /** the label pointed at changed (a scene outlines its part) */
  onPoint?: (i: number | null) => void
  /** where the pointer is on the stage, for pointing at a place by hovering it (the view follows the pointer) */
  hoverAt?: Px | null
  /** what the stage keeps at its sides (the tools' dock) */
  inset?: Inset
}) {
  const reduce = useReducedMotion()
  const at =
    places ??
    labels.map((l) => {
      const b = boxOf(l)
      return b ? onStage(b, pic) : null
    })
  const placed = placeTags(at, pic, w, h, inset)
  const [hoverTag, setHoverTag] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const overPlace = hoverAt ? under(hoverAt, at) : -1
  const pointed = open ?? hoverTag ?? (overPlace >= 0 ? overPlace : null)
  const tags = useRef<(HTMLButtonElement | null)[]>([])
  const root = useRef<HTMLDivElement | null>(null)

  const told = useRef<number | null>(null)
  useEffect(() => {
    if (told.current === pointed) return
    told.current = pointed
    onPoint?.(pointed)
  }, [pointed, onPoint])

  // Esc or a press elsewhere closes the paragraph (CO4b), before the page's own Esc leaves the item
  useEffect(() => {
    if (open === null) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      setOpen(null)
    }
    const press = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null)
    }
    window.addEventListener("keydown", key, true)
    window.addEventListener("pointerdown", press, true)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("pointerdown", press, true)
    }
  }, [open])

  // the row below the picture: laid out by the page, so where each tag is is read from it when it's pointed at
  const anchorOf = (i: number): Px | null => {
    const p = placed[i]
    if (!p) return null
    if (p.side === "left") return [p.edge, p.top + TAG_H / 2]
    if (p.side === "right") return [p.edge, p.top + TAG_H / 2]
    const el = tags.current[i]
    const r = root.current?.getBoundingClientRect()
    if (!el || !r) return null
    const b = el.getBoundingClientRect()
    return [b.left - r.left + b.width / 2, b.top - r.top]
  }
  const arm =
    pointed !== null && placed[pointed] && at[pointed]
      ? (() => {
          const a = anchorOf(pointed)
          return a ? armature(a, placed[pointed]!.side, pic, at[pointed]!) : null
        })()
      : null
  const box = pointed !== null ? at[pointed] : null
  const room = roomOf(pic, w, inset)
  const roomL = Math.max(MIN_ROOM, room.left)
  const roomR = Math.max(MIN_ROOM, room.right)
  const below = labels.map((_, i) => i).filter((i) => placed[i]?.side === "below")
  const unplaced = labels.map((_, i) => i).filter((i) => !placed[i])

  const tag = (i: number, style?: React.CSSProperties, room = roomL) => {
    const l = labels[i]
    const on = pointed === i
    const away = time !== undefined && !inTime(l, time)
    return (
      <button
        key={i}
        ref={(el) => void (tags.current[i] = el)}
        type="button"
        data-testid={`callout-${i}`}
        data-side={placed[i]?.side ?? "none"}
        data-on={on || undefined}
        data-away={away || undefined}
        aria-expanded={l.detail ? open === i : undefined}
        title={l.detail ? undefined : l.text}
        onPointerEnter={() => setHoverTag(i)}
        onPointerLeave={() => setHoverTag((x) => (x === i ? null : x))}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          if (l.detail) setOpen((o) => (o === i ? null : i))
        }}
        className={cn(
          "pointer-events-auto flex h-6 max-w-full items-center gap-1.5 truncate rounded-md border bg-raised/95 px-2 text-2xs leading-none shadow-sm transition-[color,border-color,opacity] duration-150",
          on ? "border-line-strong text-ink" : "border-line text-ink-2 hover:text-ink",
          away && !on && "opacity-30",
          l.detail ? "cursor-pointer" : "cursor-default",
        )}
        style={{ maxWidth: room, ...style }}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-ink-4")} />
        <span className="truncate">{l.text}</span>
        {l.detail && <span className="shrink-0 text-ink-4">{open === i ? "−" : "+"}</span>}
      </button>
    )
  }

  const paragraph = (i: number) => {
    const p = placed[i]
    const l = labels[i]
    if (!l.detail) return null
    const width = Math.min(300, p?.side === "right" ? roomR : p?.side === "left" ? roomL : pic.w)
    // a label with no place opens above the corner's list of them, not over its own tag
    const style: React.CSSProperties = !p
      ? { left: inset.left + MARGIN, bottom: MARGIN + unplaced.length * (TAG_H + 4) + 2, width }
      : p.side === "left"
        ? { right: w - p.edge, top: p.top + TAG_H + 4, width }
        : p.side === "right"
          ? { left: p.edge, top: p.top + TAG_H + 4, width }
          : { left: pic.x, bottom: h - p.top + 4, width }
    return (
      <motion.div
        key={`p${i}`}
        initial={reduce ? false : { opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? undefined : { opacity: 0, y: -4 }}
        transition={{ duration: 0.14 }}
        className="pointer-events-auto absolute z-[2] rounded-lg border border-line bg-raised p-3 text-xs leading-relaxed text-ink-2 shadow-md"
        style={style}
        data-testid={`callout-detail-${i}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mb-1 font-medium text-ink">{l.text}</div>
        {l.detail}
      </motion.div>
    )
  }

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-[6] overflow-hidden" data-testid="callouts">
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <AnimatePresence>
          {arm && box && (
            <motion.g
              key={`arm${pointed}`}
              data-testid="callout-arm"
              data-to={`${Math.round(arm[2][0])},${Math.round(arm[2][1])}`}
              exit={reduce ? undefined : { opacity: 0, transition: { duration: 0.12 } }}
            >
              <Arm pts={arm} reduce={!!reduce} />
              <motion.circle
                cx={arm[2][0]}
                cy={arm[2][1]}
                r={2.5}
                fill="var(--color-ink)"
                stroke={CASING}
                strokeOpacity={0.7}
                strokeWidth={1.5}
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: reduce ? 0 : 0.16, duration: 0.1 }}
              />
              {box[2] - box[0] > 8 && box[3] - box[1] > 8 && <Corners box={box} reduce={!!reduce} />}
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
      {labels.map((_, i) => {
        const p = placed[i]
        if (!p || p.side === "below") return null
        return p.side === "left"
          ? tag(i, { position: "absolute", right: w - p.edge, top: p.top }, roomL)
          : tag(i, { position: "absolute", left: p.edge, top: p.top }, roomR)
      })}
      {below.length > 0 && (
        <div
          className="absolute flex flex-wrap gap-1.5"
          style={{
            left: pic.x,
            top: placed[below[0]]!.top,
            width: Math.max(pic.w, MIN_ROOM),
          }}
        >
          {below.map((i) => tag(i, undefined, pic.w))}
        </div>
      )}
      {/* a label with no place it can be drawn at (a part off screen): listed under the stage's left (CO1b) */}
      {unplaced.length > 0 && (
        <div className="absolute flex flex-col items-start gap-1" style={{ left: inset.left + MARGIN, bottom: MARGIN }}>
          {unplaced.map((i) => tag(i, undefined, roomL))}
        </div>
      )}
      <AnimatePresence>{open !== null && paragraph(open)}</AnimatePresence>
    </div>
  )
}

/** The armature's line, drawn out from the tag over 200 ms (eased out), at once with reduced motion. The points follow
 *  the picture as it moves; the drawing out is only on the way in. */
function Arm({ pts, reduce }: { pts: Px[]; reduce: boolean }) {
  const [t, setT] = useState(reduce ? 1 : 0)
  useEffect(() => {
    if (reduce) return void setT(1)
    const start = performance.now()
    let f = 0
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 200)
      setT(1 - (1 - k) ** 3)
      if (k < 1) f = requestAnimationFrame(step)
    }
    f = requestAnimationFrame(step)
    return () => cancelAnimationFrame(f)
  }, [reduce])
  const d = pathOf(partial(pts, t))
  // the ink on a casing of the page's background, so it reads over any picture in either theme (11-18: the dark theme's
  // light ink alone was all but gone over the sample room's light floor)
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round" data-drawn={t >= 1 || undefined}>
      <path d={d} stroke={CASING} strokeOpacity={0.7} strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <path d={d} stroke="var(--color-ink)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  )
}

/** What the armature's lines are drawn on: the page's background, under the ink */
const CASING = "var(--color-background)"

/** The tools' dock on the stage's left (Frame.tsx Stage): labels keep clear of it */
export const DOCK = 56
/** Room kept beside a still with labels for their tags (raea docs/callouts.feature CO3a): detail/callouts.ts gutter's
 *  rule, in CSS so the still is sized for it from its first frame */
export const GUTTER = "clamp(124px, 18%, 240px)"

/** An item's labels, beside its picture on the stage: the picture measured where it's drawn (`find`), again as the
 *  canvas pans and zooms, and the pointer followed for pointing at a place by hovering it. Its box is the stage's. */
export function LabelLayer({
  labels,
  aspect,
  find,
  deps = [],
  time,
}: {
  labels: Label[]
  aspect: number
  /** the picture on the stage: a selector from the stage */ find: string
  /** what moves the picture without resizing it (a pan, a zoom) */ deps?: unknown[]
  /** a film's playhead (FilmLabels) */ time?: number
}) {
  const box = useRef<HTMLDivElement | null>(null)
  const at = usePictureRect(box, () => box.current?.parentElement?.querySelector<HTMLElement>(find), aspect, [...deps, labels.length])
  const [hoverAt, setHoverAt] = useState<[number, number] | null>(null)
  useEffect(() => {
    const stage = box.current?.parentElement
    if (!stage) return
    let f = 0
    let last: PointerEvent | null = null
    const move = (e: PointerEvent) => {
      last = e
      f ||= requestAnimationFrame(() => {
        f = 0
        const r = box.current?.getBoundingClientRect()
        if (r && last) setHoverAt([last.clientX - r.left, last.clientY - r.top])
      })
    }
    const leave = () => setHoverAt(null)
    stage.addEventListener("pointermove", move)
    stage.addEventListener("pointerleave", leave)
    return () => {
      cancelAnimationFrame(f)
      stage.removeEventListener("pointermove", move)
      stage.removeEventListener("pointerleave", leave)
    }
  }, [])
  return (
    <div
      ref={box}
      className={cn("pointer-events-none absolute inset-0 z-[6] transition-opacity duration-200", !at?.settled && "opacity-0")}
      data-settled={at?.settled || undefined}
      data-testid="labels"
    >
      {at && <Callouts labels={labels} pic={at.pic} w={at.w} h={at.h} hoverAt={hoverAt} time={time} inset={{ left: DOCK, right: 0 }} />}
    </div>
  )
}

/** A film's labels: the playhead read here, a leaf, so a playing film redraws its labels and not its view (Watch.tsx,
 *  #13) */
export function FilmLabels(props: Omit<Parameters<typeof LabelLayer>[0], "time">) {
  return <LabelLayer {...props} time={useTime()} />
}

/** The place's corners, marked while its armature is out (CO4a) */
function Corners({ box: [x0, y0, x1, y1], reduce }: { box: Box; reduce: boolean }) {
  const k = Math.min(10, (x1 - x0) / 3, (y1 - y0) / 3)
  const d = [
    `M${x0} ${y0 + k}V${y0}H${x0 + k}`,
    `M${x1 - k} ${y0}H${x1}V${y0 + k}`,
    `M${x1} ${y1 - k}V${y1}H${x1 - k}`,
    `M${x0 + k} ${y1}H${x0}V${y1 - k}`,
  ].join(" ")
  return (
    <motion.g
      fill="none"
      strokeLinecap="square"
      data-testid="callout-corners"
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: reduce ? 0 : 0.12, duration: 0.12 }}
    >
      <path d={d} stroke={CASING} strokeOpacity={0.7} strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <path d={d} stroke="var(--color-ink)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </motion.g>
  )
}
