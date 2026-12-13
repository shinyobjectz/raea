import { useEffect, type ReactNode } from "react"
import RaeaLockup from "~icons/brand/raea-lockup"
import BackIcon from "~icons/solar/alt-arrow-left-linear"
import { cn } from "@/lib/cn"
import { COPY } from "./copy"
import type { Step } from "./state"

// One onboarding page (raea docs/onboarding.feature OB-0). The window is the page: a strip at the top that moves the
// window (the lockup, room for macOS's traffic lights), then one column centred under it. The column reads top to
// bottom in the order a person acts: Back and where they are in the steps, the title and its one line, the step's
// content, and the step's own action with "Skip for now" beside it, directly under what it acts on. Return presses
// the action (outside a text area), Esc goes back.

/** Room the strip leaves for macOS's traffic lights when raea's window draws its own title area (raea-page-host
 *  --chrome inset says where they sit in globalThis.__raea_window); none in Chrome, on the web, or a native title bar. */
const win = (globalThis as { __raea_window?: { chrome?: string; lights?: { x: number; w: number } } }).__raea_window
const LIGHTS_ROOM = win?.chrome === "inset" && win.lights ? win.lights.x + win.lights.w + 16 : 0

/** Which progress segment a step lights; the way in (welcome, sign-in) shows none. */
const PROGRESS: Partial<Record<Step, number>> = { ai: 0, agent: 0, machine: 0, about: 1, workspace: 2, project: 2, connect: 3, plan: 4 }

export function Frame(props: {
  step: Step
  title: string
  body?: ReactNode
  children?: ReactNode
  /** the step's action: its label (naming what it does) and what it does; none for a step with its own buttons */
  action?: { label: string; run: () => void; disabled?: boolean; testid?: string }
  back?: () => void
  skip?: () => void
  wide?: boolean
}) {
  const { step, action, back, skip } = props
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key === "Escape" && back) return back()
      if (e.key === "Enter" && action && !action.disabled && t?.localName !== "textarea" && t?.localName !== "button") {
        e.preventDefault()
        action.run()
      }
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [action, back])
  const at = PROGRESS[step]
  return (
    <div className="flex h-dvh flex-col bg-ground text-ink" data-testid={`onb-${step}`}>
      <header data-drag-region data-testid="onb-header" className="flex h-13 shrink-0 items-center px-5" style={{ paddingLeft: Math.max(20, LIGHTS_ROOM) }}>
        <RaeaLockup className="h-[18px] w-[50px] shrink-0 text-ink-2" aria-label="raea" />
      </header>
      <main data-testid="onb-body" className="flex min-h-0 flex-1 justify-center overflow-y-auto px-6 pt-[7vh] pb-16">
        <div className={cn("flex w-full flex-col", props.wide ? "max-w-[600px]" : "max-w-[460px]")}>
          {(back || at !== undefined) && (
            <div className="mb-8 flex h-6 items-center justify-between gap-4">
              {back ? (
                <button type="button" data-testid="onb-back" onClick={back} className="-ml-1.5 inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-sm text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink">
                  <BackIcon className="size-3.5" aria-hidden />
                  {COPY.nav.back}
                </button>
              ) : (
                <span />
              )}
              {at !== undefined && <Progress at={at} />}
            </div>
          )}
          <h1 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-balance text-ink" data-testid="onb-title" data-text={props.title}>
            {props.title}
          </h1>
          {props.body && (
            <p className="mt-3 max-w-[54ch] text-[15px] leading-relaxed text-pretty text-ink-2" data-testid="onb-text" data-text={typeof props.body === "string" ? props.body : undefined}>
              {props.body}
            </p>
          )}
          {props.children && <div className="mt-9 flex flex-col gap-6">{props.children}</div>}
          {(action || skip) && (
            <div data-testid="onb-footer" className="mt-10 flex items-center gap-3">
              {action && (
                <button
                  type="button"
                  data-testid={action.testid ?? "onb-primary"}
                  disabled={action.disabled}
                  onClick={action.run}
                  className="keycap inline-flex h-10 items-center rounded-lg px-5 text-sm font-medium"
                >
                  {action.label}
                </button>
              )}
              {skip && (
                <button type="button" data-testid="onb-skip" onClick={skip} className={cn(!action && "-ml-3", "inline-flex h-10 items-center rounded-lg px-3 text-sm text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink")}>
                  {COPY.nav.skip}
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

/** Where the person is: one segment per step after the way in, the current one in accent, and its name. */
function Progress({ at }: { at: number }) {
  const labels = COPY.progress
  return (
    <div className="flex items-center gap-3" data-testid="onb-progress" aria-label={`Step ${at + 1} of ${labels.length}: ${labels[at]}`}>
      <span className="text-xs text-ink-4 tabular" aria-hidden>
        {labels[at]} · {at + 1} of {labels.length}
      </span>
      <ol className="flex items-center gap-1" aria-hidden>
        {labels.map((label, i) => (
          <li key={label} aria-current={i === at ? "step" : undefined} className={cn("h-[3px] w-5 rounded-full transition-colors duration-300", i === at ? "bg-accent" : i < at ? "bg-ink-3" : "bg-line-strong")} />
        ))}
      </ol>
    </div>
  )
}

/** A large choice: one of several (radio) or any of several (checkbox), as a pressed button. */
export function Choice({ on, label, onClick, testid }: { on: boolean; label: string; onClick: () => void; testid: string }) {
  return (
    <button
      type="button"
      data-testid={testid}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center rounded-lg border px-3.5 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        on ? "border-accent bg-accent-soft text-ink" : "border-line-strong text-ink-2 hover:border-ink-4 hover:bg-hover hover:text-ink",
      )}
    >
      {label}
    </button>
  )
}

/** The size every button inside an onboarding step takes (beside the step's 40 px action), over Button's own. */
export const BIG = "h-9 rounded-lg px-3.5 text-sm [&_svg]:size-4"
