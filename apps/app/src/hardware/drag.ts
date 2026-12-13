// What the kit's knobs and faders share: a drag followed on the window's pointer listeners (raea's window has no
// pointer capture to lean on: docs/hardware.feature HW2b), a range's arithmetic, and the keys that step a value.
import type { KeyboardEvent, PointerEvent } from "react"
import type { Range } from "@/model/types"
import { tick } from "./sound"

export type { Range }

export const clamp = (v: number, r: Range) => Math.min(r.max, Math.max(r.min, v))
export const snap = (v: number, r: Range) => clamp(Number((Math.round(v / r.step) * r.step).toFixed(6)), r)
export const frac = (v: number, r: Range) => (r.max === r.min ? 0 : (v - r.min) / (r.max - r.min))
/** the fill starts at zero when the range crosses it, else at the minimum */
export const origin = (r: Range) => (r.min < 0 && r.max > 0 ? frac(0, r) : 0)
const decimals = (step: number) => (step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step))))
export const formatValue = (v: number, r: Range) => `${v > 0 && r.min < 0 ? "+" : ""}${v.toFixed(decimals(r.step))}${r.unit ?? ""}`
/** how many detents a range has: its steps when they're few, else a tenth of the travel */
export const detents = (r: Range) => {
  const n = Math.round((r.max - r.min) / r.step)
  return n <= 24 ? n : 10
}

/** Which detent a value is at or past: a tick is heard as a value crosses into another. */
const detentOf = (v: number, r: Range) => Math.floor(frac(v, r) * detents(r) + 1e-9)

/** A change that ticks at each detent it crosses (a drag across many in a frame ticks once: sound.ts tick). `live`
 *  holds the value as last set, so a drag's moves (made on the render it started on) compare with the newest. */
export function ticking(live: { current: number }, r: Range, onChange: (v: number) => void) {
  return (v: number) => {
    if (v === live.current) return
    const crossed = detentOf(v, r) !== detentOf(live.current, r) || v === r.min || v === r.max
    live.current = v
    onChange(v)
    if (crossed) tick()
  }
}

/** Follows a press to its release on the window: `move` with each pointer position, `end` once it's let go. */
export function drag(e: PointerEvent, move: (x: number, y: number, fine: boolean) => void, end?: () => void) {
  e.preventDefault()
  const onMove = (m: globalThis.PointerEvent) => move(m.clientX, m.clientY, m.shiftKey)
  const onUp = () => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", onUp)
    end?.()
  }
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", onUp)
}

/** Arrows step (ten with Shift), Home and End go to the ends; true when the key was one of them. */
export function keyStep(e: KeyboardEvent, value: number, r: Range, set: (v: number) => void): boolean {
  const big = e.shiftKey ? 10 : 1
  const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[e.key]
  if (d) set(snap(value + d * r.step * big, r))
  else if (e.key === "Home") set(r.min)
  else if (e.key === "End") set(r.max)
  else return false
  e.preventDefault()
  return true
}
