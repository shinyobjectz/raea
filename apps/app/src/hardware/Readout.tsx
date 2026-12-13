// The kit's screens and lights (docs/hardware.feature HW2a): a readout (black glass, ink figures), a lamp (lit in
// accent, or a state's colour), and a stepper (two keys either side of its readout).
import type { ComponentProps, ReactNode } from "react"
import Minus from "~icons/solar/minus-linear"
import Plus from "~icons/solar/add-linear"
import { cn } from "@/lib/cn"
import { Key } from "./Key"

/** `text`: what it shows, in words, for raea's window's `ui` tool (blitz/drive.mjs reads `data-text`) */
export function Readout({ children, className, testid, text }: { children: ReactNode; className?: string; testid?: string; text?: string }) {
  return (
    <span className={cn("kit-screen inline-flex h-7 min-w-12 items-center justify-end gap-1.5 rounded-md px-2 text-xs", className)} data-testid={testid} data-text={text}>
      {children}
    </span>
  )
}

/** A readout you can type into: the same glass, as an input. */
export function ReadoutInput({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cn("kit-screen h-7 min-w-12 rounded-md px-2 text-right text-xs outline-none aria-invalid:text-fail", className)} data-kit="readout" {...rest} />
}

/** A light: off, or lit in accent (`tone` for a state's colour, a CSS colour). */
export function Lamp({ on, tone, size = 6, label }: { on: boolean; tone?: string; size?: number; label?: string }) {
  return (
    <span
      className="kit-lamp inline-block shrink-0"
      data-on={on || undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ width: size, height: size, ...(tone ? ({ "--lamp": tone } as object) : {}) }}
    />
  )
}

/** Less and more keys either side of a readout. The keys are the kit's, so they're heard as they're pressed. */
export function Stepper({
  label,
  onLess,
  onMore,
  canLess = true,
  canMore = true,
  children,
  testid,
}: {
  label: string
  onLess: () => void
  onMore: () => void
  canLess?: boolean
  canMore?: boolean
  children: ReactNode
  testid?: string
}) {
  return (
    <span className="flex items-center gap-1.5">
      <Key label={`Less ${label}`} onClick={onLess} disabled={!canLess} data-testid={testid && `${testid}-less`}>
        <Minus />
      </Key>
      {children}
      <Key label={`More ${label}`} onClick={onMore} disabled={!canMore} data-testid={testid && `${testid}-more`}>
        <Plus />
      </Key>
    </span>
  )
}
