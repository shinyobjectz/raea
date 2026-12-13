// A note's marks on the picture (raea docs/fingerprint.feature FP11a), and the tools that draw them in a pin's
// composer. Marks are hairlines that keep their width as the picture scales; a box and a lasso are tinted inside, an
// arrow has its head, a strike is dashed, a pen's line is free. A mark drawn from the picture's toolbar keeps the colour
// it was drawn in (raea cloud's three, board-simple markup.js); the rest are in the accent. Laid exactly over the
// picture; they never take the pointer.
import Arrow from "~icons/solar/arrow-right-up-linear"
import Box from "~icons/solar/crop-minimalistic-linear"
import Lasso from "~icons/solar/pen-linear"
import Strike from "~icons/solar/eraser-linear"
import Target from "~icons/solar/target-linear"
import Pen from "~icons/solar/pen-2-linear"
import { useEffect, useState, useSyncExternalStore, type PointerEvent } from "react"
import { cn } from "@/lib/cn"
import type { NoteMark, Pin } from "@/model/types"
import { Tip } from "@/ui/primitives"
import { layersUnder, markOf, MARK_KINDS, pathOf, type MarkKind, type Point } from "../marks"

const ICON: Record<MarkKind, typeof Box> = { mark: Target, box: Box, lasso: Lasso, arrow: Arrow, strike: Strike, pen: Pen }

/** The colours the picture's toolbar draws in, raea cloud's review's (board-simple markup.js COLORS) */
export const MARK_COLORS = [
  { c: "#ff4d2e", name: "Red" },
  { c: "#ffd23f", name: "Yellow" },
  { c: "#ffffff", name: "White" },
]
// the colour picked, the same for every picture in the window until another is picked
let picked = MARK_COLORS[0].c
const heard = new Set<() => void>()
/** The toolbar's colour and its setter */
export function useMarkColor(): [string, (c: string) => void] {
  const c = useSyncExternalStore((f) => (heard.add(f), () => heard.delete(f)), () => picked)
  return [c, (v) => ((picked = v), heard.forEach((f) => f()))]
}

/** A dropped pin's note without its last mark (Undo, ⌘Z), or the same note when it has none */
export function withoutLast(draft: Pin | undefined): Pin | undefined {
  if (draft?.kind !== "place" || !draft.marks?.length) return draft
  const marks = draft.marks.slice(0, -1)
  return { ...draft, marks: marks.length ? marks : undefined }
}

export function NoteMarks({ marks, faint, testid = "note-marks" }: { marks: NoteMark[]; faint?: boolean; testid?: string }) {
  if (!marks.length) return null
  const inkOf = (m: NoteMark) => (faint ? "rgb(255 255 255 / 0.7)" : (m.color ?? "var(--accent)"))
  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden data-testid={testid} data-count={marks.length}>
      {marks.map((m, i) => {
        if (m.kind === "mark") return null
        const ink = inkOf(m)
        // a line drawn with the pen is the person's own drawing: a little heavier, with a dark edge under it so a white
        // or yellow one reads on a bright frame
        if (m.kind === "pen")
          return (
            <g key={i}>
              <path d={pathOf(m)} fill="none" stroke="#000" strokeOpacity={0.35} strokeWidth={4.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              <path d={pathOf(m)} fill="none" stroke={ink} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </g>
          )
        const fill = m.kind === "box" || m.kind === "lasso" ? `color-mix(in oklch, ${ink} 14%, transparent)` : "none"
        return <path key={i} d={pathOf(m)} fill={fill} stroke={ink} strokeWidth={m.kind === "strike" ? 2.5 : 1.5} strokeDasharray={m.kind === "strike" ? "6 4" : undefined} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      })}
      {/* the arrows' heads and the clicks' rings, drawn in pixels so they stay round on a stretched box */}
      {marks.map((m, i) => (m.kind === "arrow" ? <Head key={`h${i}`} from={m.points[0]} to={m.points[1]} ink={inkOf(m)} /> : m.kind === "mark" ? <Ring key={`r${i}`} at={m.points[0]} ink={inkOf(m)} /> : null))}
    </svg>
  )
}

/** An arrow's head: two short strokes back from its point */
function Head({ from, to, ink }: { from: [number, number]; to: [number, number]; ink: string }) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0])
  const len = Math.min(0.04, Math.hypot(to[0] - from[0], to[1] - from[1]) / 3)
  const wing = (s: number): [number, number] => [to[0] - len * Math.cos(a + s * 0.5), to[1] - len * Math.sin(a + s * 0.5)]
  const [l, r] = [wing(1), wing(-1)]
  return <path d={`M${l[0]} ${l[1]}L${to[0]} ${to[1]}L${r[0]} ${r[1]}`} fill="none" stroke={ink} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
}

function Ring({ at, ink }: { at: [number, number]; ink: string }) {
  return <ellipse cx={at[0]} cy={at[1]} rx={0.012} ry={0.02} fill={`color-mix(in oklch, ${ink} 20%, transparent)`} stroke={ink} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
}

/** The composer's mark tools: one is on at a time, and the next drag on the picture draws it */
export function MarkTools({ tool, onTool, count, onClear }: { tool: MarkKind | null; onTool: (k: MarkKind | null) => void; count: number; onClear: () => void }) {
  return (
    <div className="flex items-center gap-0.5" role="toolbar" aria-label="Marks" data-testid="mark-tools">
      {MARK_KINDS.map(({ kind, label, tip }) => {
        const Icon = ICON[kind]
        const on = tool === kind
        return (
          <Tip key={kind} label={tip}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={on}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onTool(on ? null : kind)}
              className={cn("grid size-6 place-items-center rounded-md text-ink-4 hover:bg-hover hover:text-ink", on && "bg-accent/15 text-accent hover:text-accent")}
              data-testid={`mark-tool-${kind}`}
            >
              <Icon className="size-3.5" />
            </button>
          </Tip>
        )
      })}
      {count > 0 && (
        <Tip label="Clear the marks">
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClear} className="ml-auto h-6 rounded-md px-1.5 text-2xs whitespace-nowrap text-ink-4 tabular-nums hover:bg-hover hover:text-ink" data-testid="mark-clear">
            {count === 1 ? "1 mark" : `${count} marks`} ×
          </button>
        </Tip>
      )}
    </div>
  )
}

/** Drawing marks onto a dropped pin's note: the tool chosen in its composer, the stroke being drawn and its preview.
 *  `keyAt` names the render's layer at a point, when it has a layer pass; `t` is the frame shown. */
export function useMarking(
  draft: Pin | undefined,
  setDraft: (p: Pin | undefined) => void,
  keyAt: (x: number, y: number) => string | undefined,
  t: number | undefined,
  /** the picture's toolbar's Pen, Arrow or Box, when one is on (Shane 11-24: markup as raea cloud's review has it):
   *  it draws with no pin yet, in the toolbar's colour, and the first mark drops the note's pin where `start` puts it */
  bar?: { kind: MarkKind | null; color: string; start: (m: NoteMark) => Pin },
) {
  const [tool, setTool] = useState<MarkKind | null>(null)
  const [stroke, setStroke] = useState<Point[] | null>(null)
  const place = draft?.kind === "place" ? draft : undefined
  // a posted or dropped note takes its tool with it
  useEffect(() => {
    if (!place) setTool(null)
  }, [place])
  const marks = place?.marks ?? []
  const kind = bar?.kind ?? tool
  const colored = (m: NoteMark | null) => (m && bar?.kind ? { ...m, color: bar.color } : m)
  return {
    /** the next pointer-down on the picture draws, instead of moving the pin */
    drawing: !!bar?.kind || (!!tool && !!place),
    stroking: !!stroke,
    down: (p: { x: number; y: number }, e: PointerEvent<HTMLElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setStroke([[p.x, p.y]])
    },
    move: (p: { x: number; y: number }) => setStroke((s) => s && [...s, [p.x, p.y]]),
    up: () => {
      const m = colored(stroke && kind ? markOf(kind, stroke, t) : null)
      setStroke(null)
      if (!m) return
      const layers = layersUnder(m, keyAt)
      const made = layers.length ? { ...m, layers } : m
      if (place) setDraft({ ...place, marks: [...marks, made] })
      else if (bar?.kind) {
        const pin = bar.start(m)
        if (pin.kind === "place") setDraft({ ...pin, marks: [made] })
      }
    },
    preview: colored(stroke && kind ? markOf(kind, stroke) : null),
    marks,
    tools: <MarkTools tool={tool} onTool={setTool} count={marks.length} onClear={() => place && setDraft({ ...place, marks: undefined })} />,
  }
}
