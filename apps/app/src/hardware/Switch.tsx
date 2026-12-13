// Switches. A switch: accent when it's on (on is a thing you set). A slide switch: two or three named positions.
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
