// A key (docs/hardware.feature HW2a): a dark keycap that sinks onto its skirt while it's held and comes back up, heard
// going down and coming up (<Hardware> plays them from `data-kit`). `primary` is the app's ink keycap, deeper. A latch
// is a key that stays down until it's pressed again.
import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/cn"
import { sound } from "./sound"

type KeyProps = Omit<ComponentProps<"button">, "children"> & { label: string; children: ReactNode; primary?: boolean; wide?: boolean }

export function Key({ label, children, primary, wide, className, ...rest }: KeyProps) {
  return (
    <button
      type="button"
      aria-label={wide ? undefined : label}
      title={wide ? undefined : label}
      data-kit={primary ? "primary" : "key"}
      className={cn(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs font-medium disabled:pointer-events-none [&_svg]:size-3.5",
        primary ? "keycap" : "kit-cap",
        wide ? "px-3" : "w-7",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Latch({ label, on, onChange, children, className, testid }: { label: string; on: boolean; onChange: (on: boolean) => void; children: ReactNode; className?: string; testid?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      data-kit="latch"
      data-testid={testid}
      onClick={() => {
        onChange(!on)
        sound(on ? "unlatch" : "latch")
      }}
      className={cn("relative inline-flex h-7 min-w-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium [&_svg]:size-3.5", on ? "kit-sunk" : "kit-cap", className)}
    >
      {children}
      <span className="kit-lamp absolute top-1 right-1 size-1" data-on={on || undefined} aria-hidden />
    </button>
  )
}
