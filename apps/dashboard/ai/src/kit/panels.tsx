// What sits around a chat (chat.tsx): its header with a name renamed in place, the dock of things open beside it, a file
// from its folder to read, how full the agent's context is, and the month's paid-tool spend.
import { useEffect, useState, type ReactNode } from "react"
import { Code, Cpu, Download, FileText, Gauge, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Markdown } from "@/components/ai/markdown"
import { createHighlighter } from "@/lib/shiki-slim"
import { CopyButton, Head, Pill, Spin, Surface, short } from "./base"

/* ---------- a chat's header ---------- */

export function ChatHeader({ title, onRename, maxLength = 120, detail, actions }: { title: string; onRename?: (title: string) => void; maxLength?: number; detail?: ReactNode; actions?: ReactNode }) {
  const [naming, setNaming] = useState(false)
  const commit = (v: string) => { setNaming(false); const t = v.trim(); if (t && t !== title) onRename?.(t) }
  return (
    <div className="flex h-11 min-w-0 items-center gap-3">
      {/* (the status gives way to the title and the buttons when the chat is narrow, beside the dock) */}
      {naming ? (
        <input autoFocus defaultValue={title} maxLength={maxLength} aria-label="The chat's name" onFocus={(e) => e.target.select()} onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commit(e.currentTarget.value); else if (e.key === "Escape") { e.stopPropagation(); setNaming(false) } }}
          className="h-7 max-w-[60%] min-w-0 flex-1 rounded-md bg-card px-1.5 text-[14.5px] font-medium shadow-[0_0_0_1px_var(--ring)] outline-none" />
      ) : onRename ? (
        <button type="button" title="Rename" onClick={() => setNaming(true)} className="max-w-[60%] shrink-0 cursor-text truncate rounded-md px-1.5 py-0.5 text-left text-[14.5px] font-medium hover:bg-accent">{title}</button>
      ) : <h2 className="max-w-[60%] shrink-0 truncate px-1.5 text-[14.5px] font-medium">{title}</h2>}
      <div className="min-w-0 flex-1 overflow-hidden">{detail}</div>
      {actions ? <div className="flex flex-none items-center gap-1.5">{actions}</div> : null}
    </div>
  )
}

/* ---------- what's open beside a chat ---------- */

export interface DockEntry { id: string; title: string; busy?: boolean }
/** which item to show once `id` is closed: the one that was showing, or its neighbour when that is the one closed */
export function afterClose(items: readonly DockEntry[], id: string, active?: string): string | undefined {
  if (active && active !== id) return active
  const i = items.findIndex((x) => x.id === id)
  return (items[i + 1] ?? items[i - 1])?.id
}
/** Tabs when more than one thing is open, each drawn once and kept as it was while another shows. */
export function Dock<T extends DockEntry>({ label, items, activeId, onActive, onClose, onDismiss, actions, children, className }: { label: string; items: T[]; activeId?: string; onActive: (id: string) => void; onClose: (id: string) => void; onDismiss: () => void; actions?: (item: T) => ReactNode; children: (item: T) => ReactNode; className?: string }) {
  const active = items.find((x) => x.id === activeId) ?? items[0]
  return (
    <section aria-label={label} className={cn("flex min-h-0 flex-col bg-card", className)}>
      <header className="flex h-11 flex-none items-center gap-1 border-b border-border px-2">
        <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {items.map((x) => (
            <span key={x.id} className={cn("group/tab inline-flex h-8 max-w-[16rem] min-w-0 flex-none items-center rounded-lg text-[13px]", x.id === active?.id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}>
              <button type="button" role="tab" aria-selected={x.id === active?.id} onClick={() => onActive(x.id)} className="inline-flex h-full min-w-0 cursor-pointer items-center gap-1.5 pr-1 pl-2.5 font-medium">
                {x.busy ? <Spin className="flex-none" /> : null}<span className="truncate">{x.title}</span>
              </button>
              {items.length > 1 ? <button type="button" aria-label={`Close ${x.title}`} title="Close" onClick={() => onClose(x.id)} className="mr-1 inline-flex size-5 flex-none cursor-pointer items-center justify-center rounded-md hover:bg-card"><X className="size-3" /></button> : <span className="w-1.5" />}
            </span>
          ))}
        </div>
        {active && actions ? actions(active) : null}
        <Pill kind="ghost" aria-label={items.length > 1 ? "Close all" : "Close"} title={items.length > 1 ? "Close all" : "Close"} onClick={onDismiss}><X /></Pill>
      </header>
      {items.map((x) => <div key={x.id} role="tabpanel" aria-label={x.title} hidden={x.id !== active?.id} className="min-h-0 flex-1">{children(x)}</div>)}
    </section>
  )
}

/* ---------- a text file from a chat's folder ---------- */

function Highlighted({ code, language }: { code: string; language: string }) {
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    setHtml(null)
    if (language === "text" || code.length > 200_000) return
    void (async () => {
      try {
        const h = await createHighlighter({ themes: ["github-light", "github-dark"], langs: [language as never] })
        const out = h.codeToHtml(code, { lang: language, themes: { light: "github-light", dark: "github-dark" }, defaultColor: false })
        if (!off) setHtml(out)
      } catch { /* a language it doesn't know is drawn plain */ }
    })()
    return () => { off = true }
  }, [code, language])
  return html
    ? <div className="font-mono text-[12.5px] leading-relaxed [&_span]:!inline [&_pre]:!bg-transparent [&_pre]:whitespace-pre-wrap [&_pre]:outline-none [&_span]:[color:var(--shiki-light)] dark:[&_span]:[color:var(--shiki-dark)]" data-testid="kit-code" dangerouslySetInnerHTML={{ __html: html }} />
    : <pre className="font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">{code}</pre>
}
/** A document as it reads and as its source; code with its colours. */
export function ArtifactView({ title, filename, content, document: doc, language, onClose, className }: { title: string; filename: string; content: string; document: boolean; language: string; onClose: () => void; className?: string }) {
  const [source, setSource] = useState(false)
  const save = () => { const a = Object.assign(window.document.createElement("a"), { href: URL.createObjectURL(new Blob([content], { type: "text/plain" })), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }
  const seg = (v: boolean, label: string) => <button type="button" role="tab" aria-selected={source === v} onClick={() => setSource(v)} className={cn("h-6 cursor-pointer rounded-full px-2.5 text-[12.5px]", source === v ? "bg-card font-medium text-foreground shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground hover:text-foreground")}>{label}</button>
  return (
    <Surface className={cn("flex min-h-0 flex-col gap-2.5", className)}>
      <Head icon={doc ? <FileText /> : <Code />} tone="violet" title={<span title={title}>{title}</span>}
        aside={<>
          {doc ? <span role="tablist" aria-label="How it's shown" className="mr-1 inline-flex rounded-full bg-muted p-0.5">{seg(false, "Read")}{seg(true, "Source")}</span> : null}
          <CopyButton icon text={content} label="Copy" />
          <Pill kind="ghost" aria-label="Download" title="Download" onClick={save}><Download /></Pill>
          <Pill kind="ghost" aria-label="Close" title="Close" onClick={onClose}><X /></Pill>
        </>} />
      <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-muted p-4">
        {!content.trim() ? <p className="text-muted-foreground">Nothing in it yet.</p> : doc && !source ? <Markdown text={content} className="ai-md" /> : <Highlighted code={content} language={language} />}
      </div>
    </Surface>
  )
}

/* ---------- how full the agent's context is ---------- */

export function ContextMeter({ title, model, used, size, warnAt = 0.8, cells = 120, columns = 30, label }: { title: string; model?: string; used: number; size: number; warnAt?: number; cells?: number; columns?: number; label: string }) {
  const part = size > 0 ? Math.min(1, used / size) : 0, near = part >= warnAt
  const filled = Math.round(part * cells)
  return (
    <Surface className="flex flex-col gap-2.5">
      <Head icon={<Cpu />} tone="blue" title={title} aside={model} />
      <div className="flex items-baseline gap-1.5 px-0.5">
        <span className="text-[22px] font-medium tracking-tight tabular-nums">{short(used)}</span>
        <span className="flex-1 text-[12.5px] text-muted-foreground">/ {short(size)}</span>
        <span className={cn("text-[12.5px] tabular-nums", near ? "font-medium text-destructive" : "text-muted-foreground")}>{Math.round(part * 100)}%</span>
      </div>
      <div role="meter" aria-valuemin={0} aria-valuemax={size} aria-valuenow={used} aria-label={`${title}: ${Math.round(part * 100)}% full`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} className="grid gap-[3px] rounded-xl bg-muted p-2">
        {Array.from({ length: cells }, (_, i) => <span key={i} className={cn("aspect-square rounded-[3px]", i < filled ? "bg-blue-500" : "bg-foreground/8")} />)}
      </div>
      <div className="flex items-center gap-2 px-0.5 text-[12.5px]"><span className="size-2 rounded-sm bg-blue-500" /><span className="flex-1">{label}</span><span className="text-muted-foreground tabular-nums">{short(used)}</span></div>
      <p className="px-0.5 text-[12px] text-muted-foreground">{short(Math.max(0, size - used))} left{near ? ". It will start to forget the start of this chat: a new chat starts clean." : ""}</p>
    </Surface>
  )
}

/* ---------- this month's paid-tool spend against the limit ---------- */

export function UsageMeter({ title, used, limit, format, resetsAt, onRaise, raiseLabel = "Raise the limit" }: { title: string; used: number; limit: number; format: (n: number) => string; resetsAt?: string; onRaise?: () => void; raiseLabel?: string }) {
  const part = limit > 0 ? used / limit : 0, over = part >= 1
  const ends = resetsAt ? new Date(resetsAt) : null
  return (
    <Surface className="flex flex-col gap-2.5">
      <Head icon={<Gauge />} tone={over ? "red" : "amber"} title={title} />
      <div className="flex items-baseline gap-1.5 px-0.5">
        <span className="text-[22px] font-medium tracking-tight tabular-nums">{format(used)}</span>
        <span className="flex-1 text-[12.5px] text-muted-foreground">/ {format(limit)}</span>
        <span className={cn("text-[12.5px] font-medium tabular-nums", over ? "text-destructive" : "text-amber-600")}>{Math.round(part * 100)}%</span>
      </div>
      <div role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label={`${title}: ${Math.round(part * 100)}% of the limit`} className="h-1.5 overflow-hidden rounded-full bg-muted"><div style={{ width: `${Math.min(100, part * 100)}%` }} className={cn("h-full rounded-full", over ? "bg-red-500" : "bg-amber-500")} /></div>
      <div className="flex items-center gap-2 px-0.5 text-[12.5px] text-muted-foreground">
        <span className="flex-1">{over ? "Over the limit" : `${format(Math.max(0, limit - used))} left`}{ends && !Number.isNaN(+ends) ? ` · starts again ${ends.toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}</span>
        {onRaise ? <Pill onClick={onRaise}>{raiseLabel}</Pill> : null}
      </div>
    </Surface>
  )
}
