// The kit's screens and lights (docs/hardware.feature HW2a): a readout (black glass, ink figures), a lamp (lit in
// accent, or a state's colour), and a stepper (two keys either side of its readout).
import type { ReactNode } from "react"
import { cn } from "@/lib/cn"

/** `text`: what it shows, in words, for raea's window's `ui` tool (blitz/drive.mjs reads `data-text`) */
export function Readout({ children, className, testid, text }: { children: ReactNode; className?: string; testid?: string; text?: string }) {
  return (
    <span className={cn("kit-screen inline-flex h-7 min-w-12 items-center justify-end gap-1.5 rounded-md px-2 text-xs", className)} data-testid={testid} data-text={text}>
      {children}
    </span>
  )
}
