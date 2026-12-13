import { useId, useRef, type ReactNode } from "react"
import { Fader, Switch } from "@/hardware"
import { formatValue, frac, snap } from "@/hardware/drag"
import { cn } from "@/lib/cn"
import type { Range } from "@/model/types"

// The standard adjustment components: what agents compose control panels from, and what settings are built of. They
// are the kit's (src/hardware, docs/hardware.feature): a fader in its slot, a knob with detents, a switch, each heard
// as it moves; the value lit in accent (accent means "you can move this"), the number in mono beside it. Drag to set,
// Shift for fine steps, arrow keys, double-click to go back to the default.

export type { Range }
export { formatValue }

/** A label with its value: the row every control sits in. */
export function ControlRow({ label, value, children, changed }: { label: string; value?: ReactNode; children: ReactNode; changed?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2 text-xs">
        <span className={cn("text-ink-2", changed && "text-ink")}>{label}</span>
        {changed && <span aria-label="changed" className="size-1 rounded-full bg-accent" />}
        <span className="tabular ml-auto font-mono text-2xs text-ink-3">{value}</span>
      </div>
      {children}
    </div>
  )
}

/** A slider. Bipolar ranges fill from zero. */
export function Slider({ label, value, range, onChange }: { label: string; value: number; range: Range; onChange: (v: number) => void }) {
  return (
    <ControlRow label={label} value={formatValue(value, range)} changed={value !== range.default}>
      <Fader label={label} value={value} range={range} onChange={onChange} valueText={formatValue(value, range)} />
    </ControlRow>
  )
}

/** A knob control (an item's `knob`): a slider, as the rest. */
export const Knob = Slider

/** A switch. On is accent: it's a thing you set. */
export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (on: boolean) => void; hint?: string }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <label id={id} className="text-xs text-ink-2">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-2xs text-ink-4">{hint}</p>}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

/** Two values at once: a position, a framing offset. */
export function XYPad({ label, x, y, range, onChange }: { label: string; x: number; y: number; range: Range; onChange: (x: number, y: number) => void }) {
  const pad = useRef<HTMLDivElement>(null)
  const set = (cx: number, cy: number) => {
    const b = pad.current!.getBoundingClientRect()
    onChange(snap(range.min + ((cx - b.left) / b.width) * (range.max - range.min), range), snap(range.min + ((cy - b.top) / b.height) * (range.max - range.min), range))
  }
  return (
    <ControlRow label={label} value={`${formatValue(x, range)}, ${formatValue(y, range)}`} changed={x !== range.default || y !== range.default}>
      <div
        ref={pad}
        role="group"
        aria-label={label}
        tabIndex={0}
        onKeyDown={(e) => {
          const s = range.step * (e.shiftKey ? 10 : 1)
          const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
          if (d) {
            e.preventDefault()
            onChange(snap(x + d[0], range), snap(y + d[1], range))
          }
        }}
        onDoubleClick={() => onChange(range.default, range.default)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          set(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => e.buttons & 1 && set(e.clientX, e.clientY)}
        className="dot-grid relative aspect-[16/9] w-full cursor-crosshair touch-none overflow-hidden rounded-md border border-line bg-stage outline-none focus-visible:ring-1 focus-visible:ring-accent"
      >
        <span className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${frac(x, range) * 100}%` }} />
        <span className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${frac(y, range) * 100}%` }} />
        <span className="absolute size-2.5 -translate-1/2 rounded-full bg-accent shadow-[0_0_0_2px_var(--stage)]" style={{ left: `${frac(x, range) * 100}%`, top: `${frac(y, range) * 100}%` }} />
      </div>
    </ControlRow>
  )
}
