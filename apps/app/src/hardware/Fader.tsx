// A slider: a track, the value filled from its default (from zero for a range that crosses it), and a round thumb. Press anywhere on it to jump there,
// drag to move (Shift for a tenth of the travel), arrows to step, double-click to go back to the default. It ticks at
// each step it passes. `onCommit` hears the value once it's let go (a drag is one change, not one a pixel).
import { useRef } from "react"
import { cn } from "@/lib/cn"
import { drag, frac, keyStep, origin, snap, ticking, type Range } from "./drag"

export function Fader({
  label,
  value,
  range,
  onChange,
  onCommit,
  className,
  testid,
  valueText,
}: {
  label: string
  value: number
  range: Range
  onChange: (v: number) => void
  onCommit?: (v: number) => void
  className?: string
  testid?: string
  valueText?: string
}) {
  const track = useRef<HTMLDivElement>(null)
  // the value while it's moved, for the commit at the end of a drag
  const live = useRef(value)
  live.current = value
  const set = ticking(live, range, onChange)
  const at = (x: number) => {
    const b = track.current!.getBoundingClientRect()
    return snap(range.min + ((x - b.left) / b.width) * (range.max - range.min), range)
  }
  const f = frac(value, range)
  const o = origin(range)
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      data-kit="fader"
      data-testid={testid}
      onKeyDown={(e) => keyStep(e, value, range, set)}
      onKeyUp={() => onCommit?.(live.current)}
      onDoubleClick={() => (set(range.default), onCommit?.(range.default))}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const start = { x: e.clientX, v: e.shiftKey ? value : at(e.clientX) }
        if (!e.shiftKey) set(start.v)
        drag(
          e,
          (x, _y, fine) => {
            const w = track.current!.getBoundingClientRect().width
            set(fine ? snap(start.v + ((x - start.x) / w) * (range.max - range.min) * 0.1, range) : at(x))
          },
          () => onCommit?.(live.current),
        )
      }}
      className={cn("relative flex h-6 w-full cursor-ew-resize touch-none items-center rounded-sm", className)}
    >
      {/* the track, the value filled from its default, and its thumb */}
      <span className="kit-groove absolute inset-x-0 h-1 rounded-full" />
      <span className="absolute h-1 rounded-full bg-accent" style={{ left: `${Math.min(o, f) * 100}%`, width: `${Math.abs(f - o) * 100}%` }} />
      <span className="kit-thumb pointer-events-none absolute size-3.5 -translate-x-1/2 rounded-full" style={{ left: `${f * 100}%` }} />
    </div>
  )
}
