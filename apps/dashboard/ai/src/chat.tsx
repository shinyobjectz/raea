// What the dashboard loads (vendor/ai/chat.js): the dashboard's AI kit (src/kit) and its doors into the pages, each a place in
// the page's own DOM that React draws into. The page's modules stay plain JavaScript and call these.
import { useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { Toaster } from "sonner"
import { ComposerBox } from "@/kit/composer"
import { ArtifactView, ChatHeader, ContextMeter, Dock, UsageMeter, afterClose } from "@/kit/panels"
import { AgentPicker } from "@/kit/picker"
import { AwayDigest, SessionList, finishedToast, type ActivityEvent, type AwayDigestProps, type SessionListProps } from "@/kit/sessions"
import { Thread, type ThreadProps } from "./thread"

const roots = new WeakMap<Element, Root>()
const rootOf = (el: Element) => {
  let r = roots.get(el)
  if (!r) roots.set(el, (r = createRoot(el)))
  return r
}

/** a session's turns in `el`, drawn before this returns (the page reads its height and wires its pictures next) */
export function thread(el: Element, props: ThreadProps) {
  flushSync(() => rootOf(el).render(<Thread {...props} />))
}

/** what ended or came to need the person since they were last on the page, over a new chat */
export function away(el: Element, props: AwayDigestProps) {
  rootOf(el).render(<div className="ai-root"><div><AwayDigest {...props} /></div></div>)
}

/** how full the agent's context window is, as it said at its last step: in the chat's Files panel */
export function context(el: Element, p: { used: number; size: number; agent?: string }) {
  rootOf(el).render(<div className="ai-root" data-testid="chat-context"><div>
    <ContextMeter title="What the agent is holding" model={p.agent} used={p.used} size={p.size} label="This chat so far" />
  </div></div>)
}

/** this month's paid-tool spend against the workspace's limit, shown once it nears it */
export function usage(el: Element, p: { used: number; limit: number; ends?: string | null; onRaise?: () => void }) {
  const usd = (n: number) => "$" + (n >= 100 ? String(Math.round(n)) : n.toFixed(2))
  rootOf(el).render(<div className="ai-root" data-testid="chat-spend"><div>
    <UsageMeter title="Paid tools this month" used={p.used} limit={p.limit} format={usd} resetsAt={p.ends ?? undefined} onRaise={p.onRaise} />
  </div></div>)
}

/** a chat that ended while the person was looking at another: a toast that opens it. Ones that end together are one
 *  toast. */
let toasts: HTMLElement | null = null
export function finished(event: ActivityEvent, onOpen: (events: readonly ActivityEvent[]) => void) {
  if (!toasts) {
    toasts = Object.assign(document.createElement("div"), { className: "ai-root" })
    toasts.dataset.testid = "chat-toasts"
    document.body.append(toasts)
    flushSync(() => rootOf(toasts!).render(<Toaster position="bottom-right" />))
  }
  finishedToast(event, { onOpen, duration: 8000 })
}

/** the person's chats by day, with the ones they pinned first */
export function sessions(el: Element, props: SessionListProps) {
  rootOf(el).render(<div className="ai-root" data-testid="chat-sessions"><SessionList {...props} /></div>)
}

/** what's open beside a chat (12-02: a swipe graph): a dock with its tabs and close, each item drawn by the
 *  page into its own element, once (switching tabs keeps it as it was) */
export interface DockItem { id: string; title: string; href?: string; hrefLabel?: string; busy?: boolean }
function Drawn({ item, draw }: { item: DockItem; draw: (item: DockItem, host: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef("")
  useEffect(() => { if (ref.current && done.current !== item.id) { done.current = item.id; draw(item, ref.current) } }, [item.id])
  return <div ref={ref} className="cx-docked h-full min-h-0 overflow-auto" />
}
export function dock(el: Element, p: { items: DockItem[]; active?: string; onActive: (id: string) => void; onClose: (id: string, next?: string) => void; onDismiss: () => void; draw: (item: DockItem, host: HTMLElement) => void }) {
  rootOf(el).render(
    <div className="ai-root h-full" data-testid="chat-dock">
      <Dock className="h-full" label="Open beside the chat" items={p.items} activeId={p.active} onActive={p.onActive}
        onClose={(id) => p.onClose(id, afterClose(p.items, id, p.active))} onDismiss={p.onDismiss}
        actions={(item) => item.href ? <a href={item.href} className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-card-foreground">{item.hrefLabel ?? "Open in Libraries"}</a> : null}>
        {(item) => <Drawn item={item} draw={p.draw} />}
      </Dock>
    </div>,
  )
}

/** a text file from a chat's folder, to read: a document as it reads and as its source, code with its colours */
const LANG: Record<string, string> = { ts: "typescript", tsx: "tsx", js: "javascript", mjs: "javascript", jsx: "jsx", json: "json", css: "css", html: "html", py: "python", sh: "bash", yml: "yaml", yaml: "yaml", rs: "rust", toml: "toml" }
export function artifact(el: Element, p: { path: string; content: string; onClose: () => void }) {
  const name = p.path.split("/").pop() ?? p.path, ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  const doc = ext === "md" || ext === "markdown"
  rootOf(el).render(
    <div className="ai-root h-full" data-testid="chat-artifact">
      <ArtifactView className="h-full" title={p.path} filename={name} document={doc} language={doc ? "markdown" : LANG[ext] ?? "text"} content={p.content} onClose={p.onClose} />
    </div>,
  )
}

/** a chat's header: its name, renamed where it's read; beside it who it's with and how it stands, and the page's own
 *  buttons (their HTML, which the page wires once this returns) */
export function header(el: Element, p: { title: string; onRename?: (title: string) => void; status?: string; actions?: string }) {
  flushSync(() => rootOf(el).render(
    <div className="ai-root" data-testid="chat-header">
      <ChatHeader title={p.title} onRename={p.onRename}
        actions={p.actions ? <span className="flex items-center gap-1.5" dangerouslySetInnerHTML={{ __html: p.actions }} /> : undefined}
        detail={p.status ? <span className="flex min-w-0 items-center gap-2 truncate text-[12.5px] text-muted-foreground" dangerouslySetInnerHTML={{ __html: p.status }} /> : undefined} />
    </div>,
  ))
}

export interface ComposerProps {
  placeholder: string
  /** the / commands (a chat's /goal) and the @ things of the workspace (agents, workflows, projects) */
  skills?: { id: string; name: string; desc?: string }[]
  sources?: { id: string; name: string; desc?: string }[]
  /** text put in the box from outside (a starter, a message taken back): applied when it changes */
  value?: string
  /** who it's written to and as whom: small labels at the foot, each with its icon's HTML */
  pills?: { icon: string; label: string; title?: string }[]
  hint?: string
  /** a turn is under way: Send queues, and Stop is beside it while the box is empty */
  running?: boolean
  onStop?: () => void
  /** files may come with a message (the + and a drop): they're handed to onSend */
  files?: boolean
  onSend: (text: string, with_: { skills: string[]; sources: string[]; files: File[] }) => void
  onText?: (text: string) => void
  /** the chat's goal, drawn in the box's frame above the field: what it is, where it stands, and Clear */
  goal?: { text: string; state: string; tone: "working" | "checking" | "paused" | "met"; detail?: string; onClear: () => void; onResume?: () => void }
  /** who a new chat may be with, the general agent first; picking one tells the page */
  agents?: { id: string; name: string; desc?: string }[]
  agent?: string
  onAgent?: (id: string) => void
}
/** the box a message is written in, with its / and @ menus, who it's written to and how it's taken */
function Composer({ p }: { p: ComposerProps }) {
  const pills = (
    <span className="flex min-w-0 items-center gap-2 pl-1 text-[12.5px] text-muted-foreground">
      {p.agents?.length && p.onAgent ? (
        <span data-testid="chat-agent-pick" className="inline-flex shrink-0"><AgentPicker agents={p.agents} value={p.agent ?? p.agents[0]!.id} onChange={(id) => p.onAgent!(id)} searchable={p.agents.length > 6} /></span>
      ) : null}
      {(p.pills ?? []).map((x) => (
        <span key={x.label} title={x.title} className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap pl-1"><span className="inline-flex" dangerouslySetInnerHTML={{ __html: x.icon }} />{x.label}</span>
      ))}
      {p.hint ? <span className="truncate opacity-80">{p.hint}</span> : null}
    </span>
  )
  const stop = p.running && p.onStop ? (
    <button type="button" onClick={p.onStop} title="Stop this turn" aria-label="Stop" className="inline-flex h-7 items-center rounded-full border border-border px-2.5 text-[12px] text-muted-foreground hover:text-foreground">Stop</button>
  ) : null
  const g = p.goal
  const header = g ? (
    <div data-testid="chat-goal" data-tone={g.tone} className="-mx-3 -mt-3 mb-0.5 flex min-w-0 items-center gap-2 border-b border-border/70 px-3.5 py-2 text-[12px] text-muted-foreground">
      <span className={g.tone === "met" ? "inline-flex text-emerald-600" : g.tone === "paused" ? "inline-flex text-amber-600" : "inline-flex text-foreground/70"} aria-hidden>
        {g.tone === "met"
          ? <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>
          : <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>}
      </span>
      <span className="shrink-0 font-medium text-foreground/80">Goal</span>
      <span className="min-w-0 flex-1 truncate text-foreground/80" title={g.text}>{g.text}</span>
      <span className={`shrink-0 truncate ${g.tone === "met" ? "text-emerald-700" : ""} ${g.tone === "checking" ? "animate-pulse" : ""}`} title={g.detail} style={{ maxWidth: "40%" }}>{g.state}</span>
      {g.onResume ? <button type="button" onClick={g.onResume} className="shrink-0 cursor-pointer rounded-full border border-border px-2 py-0.5 text-[11.5px] text-foreground/80 hover:bg-muted">Resume</button> : null}
      <button type="button" onClick={g.onClear} title="Clear the goal (/goal clear)" aria-label="Clear the goal" className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  ) : null
  return (
    <div className="ai-root" data-testid="chat-composer">
      <div>
        <ComposerBox files={!!p.files} header={header} placeholder={p.placeholder} commands={p.skills} things={p.sources} value={p.value} onText={p.onText} left={pills} right={stop}
          onSend={(m) => { p.onSend(m.text, { skills: m.commands, sources: m.things, files: m.files }) }} />
      </div>
    </div>
  )
}
export function composer(el: Element, p: ComposerProps) {
  rootOf(el).render(<Composer p={p} />)
}

/** take React out of `el` before the page throws it away */
export function unmount(el: Element) {
  roots.get(el)?.unmount()
  roots.delete(el)
}

export const version = 1
