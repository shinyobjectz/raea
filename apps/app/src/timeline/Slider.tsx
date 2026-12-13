// A slider on a track of its own, not <input type="range">: raea's window doesn't move a range input's thumb
// (src/ui/Volume.tsx). The timeline's mask, key and Adjust panels slide their numbers with it (TL7f, TL7g).
import { type PointerEvent, useRef, useState } from "react"
import { cn } from "@/lib/cn"

/** A slider from `min` (0, or -1 for one that goes either way from as shot) to 1. Pressed or dragged, or stepped a
 *  twentieth by the arrow keys; it shows its value as it moves (onMove) and makes the edit once, when let go (onPut).
 *  One from -1 fills from its middle. Its keys are its own (data-keys=own): the editor's arrow shortcuts leave it. */
export function Slider({ name, value, title, min = 0, disabled, onMove, onPut, testid, nameClass, shown }: {
  name: string
  value: number
  title: string
  min?: 0 | -1
  disabled?: boolean
  onMove: (v: number) => void
  onPut: (v: number) => void
  testid: string
  /** the name's width, so a column of sliders lines up */
  nameClass?: string
  /** what it says for a value, when that isn't its share of the track (a brush's width in the frame's) */
  shown?: (v: number) => string
}) {
  const [moving, setMoving] = useState<number>()
  // the value before it moved: a preview puts the moving one in the clip, so `value` is no measure of a change
  const from = useRef(value)
  const v = moving ?? value
  const clamp = (n: number) => Math.min(1, Math.max(min, n))
  const move = (to: number) => {
    if (moving === undefined) from.current = value
    setMoving(to)
    onMove(to)
  }
  const put = () => {
    if (moving !== undefined && moving !== from.current) onPut(moving)
    setMoving(undefined)
  }
  // hundredths of the range under the pointer on the track
  const at = (e: { clientX: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect()
    return clamp(Math.round((min + ((e.clientX - r.left) / Math.max(1, r.width)) * (1 - min)) * 100) / 100)
  }
  const share = (n: number) => `${((n - min) / (1 - min)) * 100}%`
  const said = shown ? shown(v) : `${Math.round(v * 100)}${min < 0 ? "" : "%"}`
  // the fill: from the start, or from the middle for one that goes either way
  const fill = min < 0 ? { left: share(Math.min(0, v)), width: `${(Math.abs(v) / (1 - min)) * 100}%` } : { left: 0, width: share(v) }
  return (
    <label className="flex items-center gap-1 text-2xs text-ink-4" title={title}>
      <span className={cn("shrink-0", nameClass)}>{name}</span>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={name}
        aria-disabled={disabled || undefined}
        aria-valuemin={min}
        aria-valuemax={1}
        aria-valuenow={v}
        aria-valuetext={said}
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
          if (disabled) return
          e.currentTarget.setPointerCapture(e.pointerId)
          move(at(e))
        }}
        onPointerMove={(e) => moving !== undefined && e.buttons & 1 && move(at(e))}
        onPointerUp={put}
        onPointerCancel={put}
        onKeyDown={(e) => {
          const step = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.05 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.05 : 0
          if (!step || disabled) return
          e.preventDefault()
          e.stopPropagation()
          move(clamp(Math.round((v + step) * 20) / 20))
        }}
        onKeyUp={(e) => /^Arrow/.test(e.key) && put()}
        onBlur={put}
        className={cn("relative flex h-4 w-20 cursor-ew-resize touch-none items-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-accent", disabled && "pointer-events-none opacity-40")}
        data-testid={testid}
        data-keys="own"
        data-value={Math.round(v * 100)}
      >
        <span className="absolute inset-x-0 h-1 rounded-full bg-line-strong" />
        {min < 0 && <span className="absolute left-1/2 h-2 w-px -translate-x-1/2 bg-ink-4" />}
        <span className="absolute h-1 rounded-full bg-accent" style={fill} />
        <span className="absolute size-2.5 -translate-x-1/2 rounded-full border-2 border-ground bg-ink shadow-[0_0_0_1px_var(--line-strong)]" style={{ left: share(v) }} />
      </div>
      <span className="tabular w-7 font-mono text-ink-3">{said}</span>
    </label>
  )
}
