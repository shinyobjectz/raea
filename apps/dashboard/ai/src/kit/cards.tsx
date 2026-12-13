// The cards a run leaves in a chat (thread.tsx): a schedule it made, the workspace's workflows, what it is reading on
// the web, a plan to approve, an answer with the pages it rests on, and the pictures it made.
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { CalendarClock, CalendarDays, Check, Circle, ClipboardList, Download, Globe, ListChecks, Play, Telescope, Webhook, X, Zap } from "lucide-react"
import { cn } from "@/lib/utils"
import { Markdown } from "@/components/ai/markdown"
import { Switch } from "@/components/ui/switch"
import { Head, Inset, Pill, Spin, Surface, whenAt } from "./base"

/* ---------- a scheduled workflow a call made or changed ---------- */

export function ScheduleCard({ name, note, repeats, at, paused, onPause, onResume, onRunNow }: { name: string; note?: string; repeats: string; at: string; paused: boolean; onPause?: () => void; onResume?: () => void; onRunNow?: () => void }) {
  return (
    <Surface data-testid="chat-schedule" className="flex max-w-[30rem] flex-col gap-2.5">
      <Head icon={<CalendarClock />} tone="blue" title={name} aside={repeats} />
      <div className="px-0.5">
        <div className="text-[19px] font-medium tracking-tight">{paused ? "Paused" : whenAt(at)}</div>
        <div className="text-[12.5px] text-muted-foreground">{paused ? "It won't run until it's resumed" : "Its next run"}{note ? ` · ${note}` : ""}</div>
      </div>
      {onPause || onResume || onRunNow ? (
        <div className="flex justify-end gap-1.5">
          {paused ? (onResume ? <Pill onClick={onResume}>Resume</Pill> : null) : onPause ? <Pill onClick={onPause}>Pause</Pill> : null}
          {onRunNow ? <Pill kind="solid" onClick={onRunNow}>Run now</Pill> : null}
        </div>
      ) : null}
    </Surface>
  )
}

/* ---------- the workspace's workflows, each with its switch ---------- */

export interface Workflow { id: string; kind: "schedule" | "webhook" | "event" | "manual"; name: string; detail: string; on: boolean; at?: string }
const KIND = { manual: <Play />, schedule: <CalendarDays />, webhook: <Webhook />, event: <Zap /> }
export function WorkflowList({ title, workflows, onToggle, onOpen }: { title: string; workflows: Workflow[]; onToggle?: (w: Workflow, on: boolean) => void; onOpen?: (w: Workflow) => void }) {
  const on = workflows.filter((w) => w.on && w.kind !== "manual")
  const next = on.map((w) => w.at).filter((x): x is string => !!x).sort()[0]
  return (
    <Surface className="flex flex-col gap-2">
      <Head icon={<Zap />} title={title} aside={`${workflows.length}`} />
      <p className="px-0.5 text-[12.5px] text-muted-foreground">{on.length ? `${on.length} on.` : "None on a schedule or a trigger."}{next ? ` Next start ${whenAt(next)}.` : ""}</p>
      <ul className="flex flex-col">
        {workflows.map((w) => (
          <li key={w.id} className="flex min-h-10 items-center gap-2.5 rounded-lg px-1.5 hover:bg-accent">
            <span aria-hidden="true" className={cn("inline-flex size-6 flex-none items-center justify-center rounded-md bg-muted text-muted-foreground [&>svg]:size-3.5", w.kind === "schedule" && w.on && "bg-violet-500/12 text-violet-600")}>{KIND[w.kind]}</span>
            <button type="button" disabled={!onOpen} onClick={() => onOpen?.(w)} className="flex min-w-0 flex-1 items-baseline gap-2 text-left enabled:cursor-pointer">
              <span className={cn("flex-none font-medium", !w.on && "text-muted-foreground")}>{w.name}</span>
              <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{w.detail}</span>
            </button>
            {w.at && w.on ? <span className="flex-none text-[12px] text-muted-foreground">{whenAt(w.at)}</span> : null}
            {/* one started by hand has no switch: its press opens it, where its form is */}
            {w.kind === "manual" ? (onOpen ? <Pill className="h-6 px-2.5 text-[12px]" onClick={() => onOpen(w)}>Open</Pill> : null)
              : <Switch size="sm" checked={w.on} disabled={!onToggle} aria-label={`${w.name}: ${w.on ? "on" : "paused"}`} onCheckedChange={(v) => onToggle?.(w, v)} />}
          </li>
        ))}
      </ul>
    </Surface>
  )
}

/* ---------- a run reading the web ---------- */

export interface Source { id: string; title: string; url?: string }
const host = (s: Source) => { try { return new URL(s.url ?? "").hostname.replace(/^www\./, "") } catch { return s.title } }
export function ResearchCard({ query, steps, sources }: { query: string; steps: { label: string; done: boolean }[]; sources: Source[] }) {
  return (
    <Surface className="flex flex-col gap-2.5">
      <Head icon={<Telescope />} tone="teal" title="Research" aside={sources.length ? `${sources.length} ${sources.length === 1 ? "source" : "sources"}` : undefined} />
      <p className="px-0.5 text-[14.5px] font-medium">{query}</p>
      <ul className="flex flex-col gap-1 px-0.5 text-[13px] text-muted-foreground">
        {steps.map((s) => <li key={s.label} className="flex items-center gap-2">{s.done ? <Check aria-hidden="true" className="size-3.5 text-emerald-600" /> : <Spin />}<span className={cn(!s.done && "text-foreground")}>{s.label}</span></li>)}
      </ul>
      {sources.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {sources.slice(0, 8).map((s) => (
            <li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-6 items-center gap-1.5 rounded-full bg-muted px-2.5 text-[12px] text-muted-foreground hover:text-foreground"><Globe aria-hidden="true" className="size-3" />{host(s)}</a></li>
          ))}
          {sources.length > 8 ? <li className="inline-flex h-6 items-center px-1 text-[12px] text-muted-foreground">{sources.length - 8} more</li> : null}
        </ul>
      ) : null}
    </Surface>
  )
}

/* ---------- a project's plan, read and approved where it's asked ---------- */

export function PlanGate({ title, name, summary, steps, preview = 6, approveLabel = "Approve", rejectLabel = "Send notes", onApprove, onReject, onDownload }: { title: string; name: string; summary?: string; steps: string[]; preview?: number; approveLabel?: string; rejectLabel?: string; onApprove: () => void; onReject: () => void; onDownload?: () => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? steps : steps.slice(0, preview)
  return (
    <Surface className="flex flex-col gap-2.5">
      <Head icon={<ClipboardList />} tone="teal" title={title} aside={onDownload ? <Pill kind="ghost" aria-label="Download the plan" title="Download the plan" onClick={onDownload}><Download /></Pill> : undefined} />
      <div className="px-0.5">
        <div className="text-[14.5px] font-medium">{name}</div>
        {summary ? <p className="text-muted-foreground">{summary}</p> : null}
      </div>
      {steps.length ? (
        <Inset className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 font-medium"><ListChecks aria-hidden="true" className="size-3.5" /><span className="flex-1">Steps</span><span className="text-[12.5px] font-normal text-muted-foreground">{steps.length}</span></div>
          <ol className="flex flex-col gap-1.5">
            {shown.map((s, i) => <li key={i} className="flex items-start gap-2.5 text-foreground/80"><Circle aria-hidden="true" className="mt-[3px] size-3.5 flex-none text-muted-foreground/60" />{s}</li>)}
          </ol>
          {steps.length > preview ? <button type="button" onClick={() => setAll(!all)} className="cursor-pointer self-start pl-6 text-[12.5px] text-muted-foreground hover:text-foreground">{all ? "Show fewer" : `${steps.length - preview} more`}</button> : null}
        </Inset>
      ) : null}
      <div className="flex justify-end gap-1.5"><Pill onClick={onReject}>{rejectLabel}</Pill><Pill kind="solid" onClick={onApprove}>{approveLabel}</Pill></div>
    </Surface>
  )
}

/* ---------- an answer that names the pages it rests on ---------- */

/** The answer's [n] marks open their page, and the pages are listed over it in the order of their numbers
 *  (`sources[n - 1]` is mark n; one with no url is a number nothing was given for). */
export function CitedAnswer({ title, text, sources, max = 6 }: { title: string; text: string; sources: Source[]; max?: number }) {
  const [all, setAll] = useState(false)
  const real = sources.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => s.url)
  const marked = text.replace(/\[(\d+)\](?!\()/g, (m, d) => { const s = sources[+d - 1]; return s?.url ? `[\\[${d}\\]](${s.url})` : m })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Globe aria-hidden="true" className="size-3.5" /><span className="font-medium text-foreground">{title}</span><span>{real.length} {real.length === 1 ? "source" : "sources"}</span></div>
      <ul className="flex flex-wrap gap-1.5">
        {(all ? real : real.slice(0, max)).map((s) => (
          <li key={s.id} className="max-w-[15rem] min-w-0">
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex h-full flex-col gap-0.5 rounded-xl bg-card px-2.5 py-1.5 shadow-[0_0_0_1px_var(--border)] hover:bg-accent">
              <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground"><span className="truncate">{host(s)}</span><span className="ml-auto rounded bg-muted px-1 font-mono text-[10.5px]">{s.n}</span></span>
              <span className="line-clamp-2 text-[12.5px] leading-snug font-medium">{s.title}</span>
            </a>
          </li>
        ))}
        {real.length > max ? <li><Pill className="h-full min-h-7" onClick={() => setAll(!all)}>{all ? "Fewer" : `${real.length - max} more`}</Pill></li> : null}
      </ul>
      <Markdown text={marked} className="ai-md" />
    </div>
  )
}

/* ---------- the pictures a run made ---------- */

export interface Picture { id: string; url: string; alt?: string }
export function PictureGrid({ pictures, waiting = 0, onDownload }: { pictures: Picture[]; waiting?: number; onDownload?: (p: Picture) => void }) {
  const [open, setOpen] = useState<Picture | null>(null)
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(null) } }
    document.addEventListener("keydown", key, true)
    return () => document.removeEventListener("keydown", key, true)
  }, [open])
  const n = pictures.length + waiting
  return (
    <Surface className={cn("grid gap-1.5 p-1.5", n === 1 ? "grid-cols-1" : n === 2 || n === 4 ? "grid-cols-2" : "grid-cols-3")}>
      {pictures.map((p) => (
        <div key={p.id} className="group/pic relative aspect-square overflow-hidden rounded-xl bg-muted">
          <button type="button" onClick={() => setOpen(p)} aria-label={`Open ${p.alt ?? "the picture"}`} className="block size-full cursor-zoom-in"><img src={p.url} alt={p.alt ?? ""} loading="lazy" className="size-full object-cover" /></button>
          {onDownload ? <button type="button" onClick={() => onDownload(p)} aria-label={`Save ${p.alt ?? "the picture"}`} title="Save" className="absolute top-1.5 right-1.5 inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover/pic:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"><Download className="size-3.5" /></button> : null}
        </div>
      ))}
      {Array.from({ length: waiting }, (_, i) => <div key={`w${i}`} role="status" aria-label="A picture is on its way" className="flex aspect-square animate-pulse items-center justify-center rounded-xl bg-muted text-muted-foreground motion-reduce:animate-none"><Spin /></div>)}
      {open ? createPortal(
        <div className="ai-root">
          <div role="dialog" aria-modal="true" aria-label={open.alt ?? "Picture"} onClick={() => setOpen(null)} className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/80 p-6">
            <img src={open.url} alt={open.alt ?? ""} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain" />
            <div className="absolute top-4 right-4 flex gap-2" onClick={(e) => e.stopPropagation()}>
              {onDownload ? <button type="button" onClick={() => onDownload(open)} aria-label="Save" title="Save" className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"><Download className="size-4" /></button> : null}
              <button type="button" autoFocus onClick={() => setOpen(null)} aria-label="Close" title="Close" className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"><X className="size-4" /></button>
            </div>
          </div>
        </div>, document.body) : null}
    </Surface>
  )
}
