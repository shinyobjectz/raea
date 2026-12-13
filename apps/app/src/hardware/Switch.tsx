// Switches. A switch: accent when it's on (on is a thing you set). A slide switch: two or three named positions.
import { cn } from "@/lib/cn"
import { sound } from "./sound"

export function Switch({
  checked,
  onChange,
  label,
  testid,
  disabled,
  size = "sm",
}: {
  checked: boolean
  onChange: (on: boolean) => void
  label: string
  testid?: string
  disabled?: boolean
  size?: "sm" | "md"
}) {
  // the well and its thumb in px, the thumb centred with the same gap all round (its travel: the well less the thumb
  // and both gaps)
  const g = size === "sm" ? { w: 28, h: 16, t: 12 } : { w: 36, h: 20, t: 16 }
  const gap = (g.h - g.t) / 2
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-kit="switch"
      data-testid={testid}
      data-text={checked ? "on" : "off"}
      onClick={() => {
        onChange(!checked)
        sound(checked ? "unlatch" : "latch")
      }}
      className="kit-groove relative shrink-0 rounded-full transition-colors duration-150 disabled:opacity-40"
      // the well lit when it's on (inline: the well's own colour is a utility of the same weight)
      style={{ width: g.w, height: g.h, ...(checked ? { backgroundColor: "var(--accent)" } : {}) }}
    >
      <span
        className="kit-thumb pointer-events-none absolute rounded-full"
        style={{ ...(checked ? { backgroundColor: "var(--accent-ink)" } : {}), width: g.t, height: g.t, top: gap, left: gap, transform: `translateX(${checked ? g.w - g.t - 2 * gap : 0}px)` }}
      />
    </button>
  )
}

export function SlideSwitch<T extends string>({
  label,
  value,
  options,
  onChange,
  testid,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  testid?: string
}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value))
  const n = options.length
  // each position as wide as the longest label (about 7 px a letter at 12 px, and its padding): an explicit width,
  // as raea's window sized the grid's columns from nothing and cut "Night" short
  const slot = Math.max(52, 20 + 7 * Math.max(...options.map((o) => o.label.length)))
  const go = (j: number) => {
    if (j === i || j < 0 || j >= n) return
    onChange(options[j].value)
    sound("tick")
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      tabIndex={0}
      data-kit="slide"
      data-testid={testid}
      onKeyDown={(e) => {
        const d = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key]
        if (!d) return
        e.preventDefault()
        go(i + d)
      }}
      className="kit-groove relative grid h-7 rounded-md p-[3px]"
      style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, width: n * slot + 6 }}
    >
      {/* the cap, slid to the pick */}
      <span
        className="kit-thumb pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] rounded-[4px]"
        style={{ width: `calc((100% - 6px) / ${n})`, transform: `translateX(${i * 100}%)` }}
      />
      {options.map((o, j) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={j === i}
          tabIndex={-1}
          onClick={() => go(j)}
          data-testid={testid && `${testid}-${o.value}`}
          className={cn("relative z-10 truncate px-2.5 text-xs transition-colors duration-150", j === i ? "text-ink" : "text-ink-4 hover:text-ink-2")}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
