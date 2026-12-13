import { useState } from "react"
import Check from "~icons/solar/check-circle-linear"
import Danger from "~icons/solar/danger-triangle-linear"
import Close from "~icons/solar/close-circle-linear"
import { cn } from "@/lib/cn"
import { worst, type Check as C, type State } from "./guidelines"

// How a post does against one network's guidelines: one line saying ready, warnings or not ready, opened to every
// check (shape, crop, safe zone, length, size, caption, hashtags). Passes in the results' green, failures in red,
// warnings in ink with a triangle: a warning never stops Publish, a failure does.

export function StateIcon({ state, className }: { state: State; className?: string }) {
  if (state === "pass") return <Check className={cn("size-3.5 shrink-0 text-pass", className)} aria-label="passes" />
  if (state === "fail") return <Close className={cn("size-3.5 shrink-0 text-fail", className)} aria-label="fails" />
  return <Danger className={cn("size-3.5 shrink-0 text-ink-3", className)} aria-label="warning" />
}

const say = (cs: C[]) => {
  const fails = cs.filter((c) => c.state === "fail").length
  const warns = cs.filter((c) => c.state === "warn").length
  if (fails) return `Not ready: ${fails} ${fails === 1 ? "problem" : "problems"}`
  if (warns) return `Ready, ${warns} ${warns === 1 ? "note" : "notes"}`
  return "Ready"
}

export function Checks({ checks, network, testid }: { checks: C[]; network: string; testid?: string }) {
  const state = worst(checks)
  const [open, setOpen] = useState(state !== "pass")
  return (
    <div data-testid={testid ?? `checks-${network}`} data-text={state}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left text-2xs text-ink-3 hover:text-ink" aria-expanded={open}>
        <StateIcon state={state} />
        <span className="flex-1">{say(checks)}</span>
        <span className="text-ink-4">{open ? "Hide checks" : `${checks.length} checks`}</span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5 border-l border-line pl-3">
          {checks.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-2xs leading-4" data-testid={`check-${network}-${c.id}`} data-text={c.state}>
              <StateIcon state={c.state} className="mt-px size-3" />
              <span className="min-w-0">
                <span className="text-ink-2">{c.label}</span>
                {c.detail && <span className="text-ink-4"> · {c.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
