// A new workspace's few steps (home.tsx), each ticked by the workspace itself: how many are done, the next one open
// with what it's for and its button, the rest a press away.
import { useState } from "react"
import { Check, ChevronDown, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Inset, Pill, Spin, Surface } from "./base"

export interface SetupStep { id: string; title: string; status: "done" | "todo"; description?: string; action?: string }

/** how much is done, as a ring */
function Ring({ part }: { part: number }) {
  const r = 8, c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" className="flex-none -rotate-90">
      <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" className="stroke-foreground/10" />
      <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - part)} className="stroke-emerald-500 transition-[stroke-dashoffset] duration-500" />
    </svg>
  )
}

export function SetupChecklist({ steps, title, completeTitle = title, onAction, onDismiss }: { steps: SetupStep[]; title: string; completeTitle?: string; onAction?: (s: SetupStep) => void | Promise<void>; onDismiss?: () => void }) {
  const done = steps.filter((s) => s.status === "done").length, complete = done === steps.length
  const next = steps.find((s) => s.status !== "done")?.id ?? null
  const [chosen, setChosen] = useState<string | null | undefined>()
  const [folded, setFolded] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const open = chosen === undefined ? next : chosen
  const act = async (s: SetupStep) => { setBusy(s.id); try { await onAction?.(s) } finally { setBusy(null) } }
  return (
    <Surface data-testid="setup" className="flex w-80 max-w-full flex-col gap-2 text-left">
      <div className="flex items-center gap-2.5 pl-0.5">
        <Ring part={steps.length ? done / steps.length : 1} />
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate font-medium">{complete ? completeTitle : title}</span>
          <span className="text-[12px] text-muted-foreground">{done} of {steps.length} done</span>
        </div>
        <Pill kind="ghost" aria-expanded={!folded} aria-label={folded ? "Show the steps" : "Hide the steps"} title={folded ? "Show the steps" : "Hide the steps"} onClick={() => setFolded(!folded)}><ChevronDown className={cn("transition-transform", folded && "-rotate-90")} /></Pill>
        {onDismiss ? <Pill kind="ghost" aria-label="Dismiss" title="Dismiss" onClick={onDismiss}><X /></Pill> : null}
      </div>
      {folded ? null : (
        <Inset className="p-1">
          <ol className="flex flex-col gap-0.5">
            {steps.map((s) => {
              const on = open === s.id, ticked = s.status === "done"
              return (
                <li key={s.id} data-step={s.id} data-status={s.status} className={cn("rounded-lg", on && "bg-card shadow-[0_0_0_1px_rgba(0,0,0,0.05)]")}>
                  <button type="button" aria-expanded={on} onClick={() => setChosen(on ? null : s.id)} className="flex w-full cursor-pointer items-center gap-2.5 px-2.5 py-2 text-left">
                    {ticked
                      ? <span aria-label="Done" className="inline-flex size-4 flex-none items-center justify-center rounded-full bg-emerald-500 text-white"><Check className="size-2.5" strokeWidth={3.5} /></span>
                      : <span aria-label="To do" className="size-4 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--ink-4)]" />}
                    <span className={cn("min-w-0 flex-1 truncate", ticked && "text-muted-foreground")}>{s.title}</span>
                  </button>
                  {on && (s.description || (s.action && !ticked)) ? (
                    <div className="flex flex-col items-start gap-2 pr-3 pb-2.5 pl-[36px]">
                      {s.description ? <p className="text-[12.5px] text-muted-foreground">{s.description}</p> : null}
                      {s.action && !ticked && onAction ? <Pill kind="solid" disabled={busy === s.id} onClick={() => void act(s)}>{busy === s.id ? <Spin /> : null}{s.action}</Pill> : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </Inset>
      )}
    </Surface>
  )
}
