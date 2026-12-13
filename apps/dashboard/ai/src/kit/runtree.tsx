// Agents at work, as a tree (stage.tsx): each with where it stands and how long it has taken, the ones it started
// under it, and its steps, its task and what it said a press away.
import { useState } from "react"
import { Check, ChevronRight, CircleAlert, CircleDashed } from "lucide-react"
import { cn } from "@/lib/utils"
import { Spin, Surface, span, useTick } from "./base"

export type RunStatus = "running" | "done" | "error" | "queued"
export interface RunStep { id: string; label: string; status: RunStatus }
export interface RunNode {
  id: string
  name: string
  status: RunStatus
  /** where it stands, in a few words */
  step?: string
  steps?: RunStep[]
  /** what it was asked, and what it said at the end */
  task?: string
  output?: string
  agents?: RunNode[]
  startedAt?: number
  endedAt?: number
}
export interface RunTreeProps { agents: RunNode[]; defaultExpanded?: string[]; working?: boolean }

const flat = (list: RunNode[]): RunNode[] => list.flatMap((a) => [a, ...flat(a.agents ?? [])])
function Mark({ status, className }: { status: RunStatus; className?: string }) {
  if (status === "running") return <Spin className={cn("flex-none text-muted-foreground", className)} />
  if (status === "done") return <Check aria-label="Done" className={cn("size-3.5 flex-none text-emerald-600", className)} strokeWidth={2.5} />
  if (status === "error") return <CircleAlert aria-label="Failed" className={cn("size-3.5 flex-none text-destructive", className)} />
  return <CircleDashed aria-label="Waiting" className={cn("size-3.5 flex-none text-muted-foreground/70", className)} />
}
const took = (a: RunNode, now: number) => (a.startedAt ? span((a.endedAt ?? (a.status === "running" ? now : a.startedAt)) - a.startedAt) : "")

function Node({ a, open, toggle, now }: { a: RunNode; open: Set<string>; toggle: (id: string) => void; now: number }) {
  const on = open.has(a.id)
  const more = !!(a.task || a.output || a.steps?.length)
  const at = a.step ?? a.steps?.findLast((s) => s.status === "running")?.label ?? a.steps?.at(-1)?.label ?? (a.status === "queued" ? "Queued" : "")
  const time = a.status === "queued" ? "" : took(a, now)
  const row = (
    <>
      <Mark status={a.status} />
      <span className="flex-none font-medium">{a.name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{at}</span>
      {time ? <span className="flex-none text-[12px] text-muted-foreground tabular-nums">{time}</span> : null}
      {more ? <ChevronRight aria-hidden="true" className={cn("size-3.5 flex-none text-muted-foreground transition-transform", on && "rotate-90")} /> : null}
    </>
  )
  return (
    <li data-agent={a.id} data-status={a.status}>
      {more
        ? <button type="button" aria-expanded={on} onClick={() => toggle(a.id)} className="flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-left hover:bg-accent">{row}</button>
        : <div className="flex min-h-7 items-center gap-2 px-1.5">{row}</div>}
      {on && more ? (
        <div className="mt-0.5 mb-1.5 ml-[13px] flex flex-col gap-1.5 border-l border-border pl-[15px] text-[12.5px]">
          {a.task ? <p className="text-muted-foreground">{a.task}</p> : null}
          {a.steps?.length ? (
            <ol className="flex flex-col gap-1">
              {a.steps.map((s) => <li key={s.id} className="flex items-start gap-2"><Mark status={s.status} className="mt-[3px] size-3" /><span className={cn(s.status === "error" ? "text-destructive" : s.status !== "running" && "text-muted-foreground")}>{s.label}</span></li>)}
            </ol>
          ) : null}
          {a.output ? <p className="whitespace-pre-wrap">{a.output}</p> : null}
        </div>
      ) : null}
      {a.agents?.length ? <ul className="ml-[13px] flex flex-col border-l border-border pl-2">{a.agents.map((c) => <Node key={c.id} a={c} open={open} toggle={toggle} now={now} />)}</ul> : null}
    </li>
  )
}

export function RunTree({ agents, defaultExpanded = [], working }: RunTreeProps) {
  // what the person opened or closed stays so; what's open by default follows the page (a step that starts opens)
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const open = new Set([...defaultExpanded.filter((id) => chosen[id] !== false), ...Object.keys(chosen).filter((id) => chosen[id])])
  const all = flat(agents)
  const busy = working ?? all.some((a) => a.status === "running")
  const failed = all.some((a) => a.status === "error")
  useTick(busy)
  const now = Date.now()
  const from = Math.min(...all.map((a) => a.startedAt ?? Infinity)), to = busy ? now : Math.max(...all.map((a) => a.endedAt ?? a.startedAt ?? 0))
  const n = all.length, word = n === 1 ? "agent" : "agents"
  return (
    <Surface data-testid="run-tree" className="flex flex-col gap-1.5 text-[13px]">
      <div className="flex items-center gap-2 px-0.5" role="status">
        <span aria-hidden="true" className={cn("inline-flex size-6 flex-none items-center justify-center rounded-md", busy ? "bg-muted text-muted-foreground" : failed ? "bg-red-500/12 text-red-600" : "bg-emerald-500/12 text-emerald-600")}>{busy ? <Spin /> : failed ? <CircleAlert className="size-3.5" /> : <Check className="size-3.5" strokeWidth={2.5} />}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{busy ? `Running ${n} ${word}` : `Ran ${n} ${word}`}</span>
        {Number.isFinite(from) && to > from ? <span className="flex-none text-[12px] text-muted-foreground tabular-nums">{span(to - from)}</span> : null}
      </div>
      <ul className="flex flex-col">{agents.map((a) => <Node key={a.id} a={a} open={open} toggle={(id) => setChosen((c) => ({ ...c, [id]: !open.has(id) }))} now={now} />)}</ul>
    </Surface>
  )
}
