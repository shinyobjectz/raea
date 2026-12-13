// The curve between two keys, edited by hand (docs/timeline.feature TL5c): a cubic bezier's two handles dragged on a
// graph, or a preset. Time runs left to right, the value's travel bottom to top; a handle may go above or below the
// graph (the value overshoots), never left or right of it (time doesn't run back). A curve shaped by hand can be saved
// by name for the workspace (curves.ts), and is a preset in every timeline there from then on.
import { useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { useSavedCurves } from "./curves"
import { usePalette } from "./palette"
import type { Ease } from "./sdk"

const W = 168
const H = 112
const PAD = 14
/** how far above and below the graph a handle may go, in the value's travel */
const OVER = 0.6

export const handlesOf = (e: Ease | undefined): [number, number, number, number] => (Array.isArray(e) ? e : [0.25, 0.25, 0.75, 0.75])
const same = (a: Ease | undefined, b: Ease) => JSON.stringify(a ?? "linear") === JSON.stringify(b)

export function CurveEditor({ ease, onChange, onDone }: { ease: Ease | undefined; onChange: (e: Ease) => void; /** a drag ended: the curve as it was left */ onDone?: (e: Ease) => void }) {
  const { eases } = usePalette()
  const { saved, save, forget } = useSavedCurves()
  // the name being typed for the curve as it stands (open while it isn't undefined), and why it couldn't be kept
  const [naming, setNaming] = useState<string>()
  const [why, setWhy] = useState<string>()
  // a bezier no preset is: one shaped by hand, which can be saved
  const shaped = Array.isArray(ease) && !Object.values(eases).some((e) => same(ease, e))
  const svg = useRef<HTMLDivElement>(null)
  const drag = useRef<0 | 1>(undefined)
  const last = useRef<Ease>(undefined)
  const [x1, y1, x2, y2] = handlesOf(ease)
  const px = (x: number) => PAD + x * (W - 2 * PAD)
  const py = (y: number) => H - PAD - y * (H - 2 * PAD)
  const at = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect()
    const x = (e.clientX - r.left - PAD) / (W - 2 * PAD)
    const y = (H - PAD - (e.clientY - r.top)) / (H - 2 * PAD)
    return [Math.round(Math.min(1, Math.max(0, x)) * 100) / 100, Math.round(Math.min(1 + OVER, Math.max(-OVER, y)) * 100) / 100]
  }
  const moved = (e: React.PointerEvent) => {
    if (drag.current === undefined) return
    const [x, y] = at(e)
    const next: Ease = drag.current === 0 ? [x, y, x2, y2] : [x1, y1, x, y]
    last.current = next
    onChange(next)
  }
  const held = ease === "hold"
  // the handles are elements of their own over the drawing: raea's window draws an inline SVG as a picture, so a
  // handle inside it couldn't be pressed there
  const handle = (i: 0 | 1, x: number, y: number) => (
    <span
      role="slider"
      aria-label={i === 0 ? "The curve's first handle" : "The curve's second handle"}
      aria-valuenow={Math.round(y * 100)}
      className="absolute size-3 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full bg-accent ring-2 ring-side active:cursor-grabbing"
      style={{ left: px(x), top: py(y) }}
      data-testid={`curve-handle-${i + 1}`}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = i
      }}
      onPointerMove={moved}
      onPointerUp={() => {
        drag.current = undefined
        if (last.current) onDone?.(last.current)
        last.current = undefined
      }}
    />
  )
  return (
    <div className="flex items-start gap-2" data-testid="curve-editor" data-ease={JSON.stringify(ease ?? "linear")}>
      <div ref={svg} className="relative shrink-0 touch-none rounded-md bg-stage ring-1 ring-line select-none" style={{ width: W, height: H }}>
      <svg width={W} height={H} className="pointer-events-none absolute inset-0" role="img" aria-label="The curve between these two keys">
        <rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} className="fill-none stroke-line" strokeWidth={1} />
        <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} className="stroke-line" strokeWidth={1} strokeDasharray="3 3" />
        {held ? (
          <path d={`M ${px(0)} ${py(0)} L ${px(1)} ${py(0)} L ${px(1)} ${py(1)}`} className="fill-none stroke-accent" strokeWidth={2} />
        ) : (
          <path d={`M ${px(0)} ${py(0)} C ${px(x1)} ${py(y1)}, ${px(x2)} ${py(y2)}, ${px(1)} ${py(1)}`} className="fill-none stroke-accent" strokeWidth={2} data-testid="curve-path" />
        )}
        {!held && <line x1={px(0)} y1={py(0)} x2={px(x1)} y2={py(y1)} className="stroke-ink-4" strokeWidth={1} />}
        {!held && <line x1={px(1)} y1={py(1)} x2={px(x2)} y2={py(y2)} className="stroke-ink-4" strokeWidth={1} />}
      </svg>
      {!held && handle(0, x1, y1)}
      {!held && handle(1, x2, y2)}
      </div>
      <div className="flex flex-col gap-0.5" role="radiogroup" aria-label="Curve presets">
        {Object.entries(eases).map(([name, e]) => (
          <span key={name} className="group/preset flex items-center">
            <button
              type="button"
              role="radio"
              aria-checked={same(ease, e)}
              onClick={() => (onChange(e), onDone?.(e))}
              className={cn("flex-1 rounded-sm px-2 py-0.5 text-left text-2xs text-ink-3 hover:bg-hover hover:text-ink", same(ease, e) && "bg-selected text-ink")}
              title={name in saved ? "Saved in this workspace" : undefined}
              data-testid={`curve-preset-${slug(name)}`}
            >
              {name}
            </button>
            {/* one saved in the workspace can be forgotten; raea's and a plugin's can't */}
            {name in saved && forget && (
              <button type="button" onClick={() => void forget(name).catch((x: Error) => setWhy(x.message))} aria-label={`Forget the curve ${name}`} title="Forget this curve in the workspace" className="rounded-sm px-1 text-2xs text-ink-4 opacity-0 group-hover/preset:opacity-100 hover:text-ink focus:opacity-100" data-testid={`curve-forget-${slug(name)}`}>
                ×
              </button>
            )}
          </span>
        ))}
        {/* a curve shaped by hand, saved by name for the workspace: every timeline in it offers it from then on */}
        {save && shaped && naming === undefined && (
          <button type="button" onClick={() => (setNaming(""), setWhy(undefined))} title="Keep this curve by name, for every timeline in this workspace" className="mt-1 rounded-sm px-2 py-0.5 text-left text-2xs text-accent hover:bg-hover" data-testid="curve-save">
            Save curve…
          </button>
        )}
        {save && naming !== undefined && (
          <form
            className="mt-1 flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              const name = naming.trim()
              if (!name) return setWhy("Give it a name")
              if (name in eases && !(name in saved)) return setWhy(`There is a curve called ${name} already`)
              if (!Array.isArray(ease)) return setNaming(undefined)
              void save(name, ease).then(
                () => (setNaming(undefined), setWhy(undefined)),
                (x: Error) => setWhy(x.message),
              )
            }}
          >
            <input
              autoFocus
              value={naming}
              maxLength={32}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setNaming(undefined), setWhy(undefined))}
              placeholder="Its name"
              aria-label="The curve's name"
              className="h-5 w-24 rounded-sm bg-raised px-1 text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
              data-testid="curve-name"
            />
            <button type="submit" className="rounded-sm px-1.5 text-2xs text-accent hover:bg-hover" data-testid="curve-save-as">
              Save
            </button>
          </form>
        )}
        {why && (
          <span className="max-w-32 text-2xs text-warn" role="status" data-testid="curve-why">
            {why}
          </span>
        )}
      </div>
    </div>
  )
}

const slug = (name: string) => name.replace(/ /g, "-")
