// The kit's gallery, for looking at it: every piece on the dashboard's own colours with raea's kind of content
// (samples.ts). Built by gallery.ts into ai/.gallery (not committed); ?only=a,b draws just those.
import { Component, useState, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"
import { Markdown } from "@/components/ai/markdown"
import { ToolCallCard, ToolCallGroup } from "@/components/ai/tool-call-card"
import { Pill } from "@/kit/base"
import { CitedAnswer, PictureGrid, PlanGate, ResearchCard, ScheduleCard, WorkflowList } from "@/kit/cards"
import { ComposerBox } from "@/kit/composer"
import { ArtifactView, ChatHeader, ContextMeter, Dock, UsageMeter } from "@/kit/panels"
import { AgentPicker, PartyPicker } from "@/kit/picker"
import { TableResult } from "@/kit/results"
import { RunTree } from "@/kit/runtree"
import { AwayDigest, SessionList, finishedToast } from "@/kit/sessions"
import { SetupChecklist } from "@/kit/setup"
import { ThoughtMap } from "@/kit/thoughtmap"
import { Byline, FileChips, FollowUps, NotifyWhenDone, Question, Queue, Recovery, ReplyActions, StoppedLine, Thinking } from "@/kit/turn"
import { S } from "./samples"
import { Thread } from "./thread"

/** what a piece called back with, kept for check.mjs to read (window.__kit) */
const said = (what: string) => (...a: unknown[]) => void ((window as unknown as { __kit?: unknown[] }).__kit ??= []).push([what, ...a])

function PartyDemo() {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [who, setWho] = useState("")
  return (
    <div className="flex h-8 items-center gap-3">
      {open
        ? <PartyPicker parties={S.parties} query={q} onQuery={setQ} placeholder="Find a person or an agent" onClose={() => setOpen(false)} onPick={(p) => { said("party")(p.actor.id); setWho(p.actor.name); setOpen(false) }} anchor={<button type="button" className="h-8 w-40 rounded-full bg-muted text-[12.5px]">Picking…</button>} />
        : <Pill data-testid="party-open" onClick={() => setOpen(true)}>Pick who signs off</Pill>}
      <span className="text-[12.5px] text-muted-foreground">{who}</span>
    </div>
  )
}
function DockDemo() {
  const [items, setItems] = useState(S.dock), [on, setOn] = useState<string | undefined>(S.dock[0].id)
  return <div className="h-48"><Dock className="h-full rounded-xl shadow-[0_0_0_1px_var(--border)]" label="Open beside the chat" items={items} activeId={on} onActive={setOn} onClose={(id) => setItems(items.filter((x) => x.id !== id))} onDismiss={() => setItems([])}>{(x) => <p className="p-4 text-[13px] text-muted-foreground">{x.title}, drawn by the page</p>}</Dock></div>
}

const ALL: [string, () => ReactNode][] = [
  ["raea-thread", () => <Thread {...S.thread} />],
  ["composer", () => <div className="pt-24"><ComposerBox {...S.composer} onSend={said("send")} left={<AgentPicker agents={S.agents} value="general" onChange={() => {}} />} /></div>],
  ["session-list", () => <div className="w-72"><SessionList {...S.sessions} onSelect={said("select")} onRename={said("rename")} onPin={said("pin")} onArchive={said("archive")} /></div>],
  ["away-digest", () => <AwayDigest {...S.away} onSelect={said("away")} onDismiss={said("away-dismiss")} />],
  ["finished-toast", () => <><Pill data-testid="toast-fire" onClick={() => finishedToast(S.away.events[0], { onOpen: () => {} })}>A chat ends</Pill><Toaster position="bottom-right" /></>],
  ["chat-header", () => <ChatHeader title="Explore our data" onRename={said("title")} detail={<span className="text-[12.5px] text-muted-foreground">General agent · working</span>} actions={<Pill>Files</Pill>} />],
  ["dock", () => <DockDemo />],
  ["artifact-document", () => <div className="h-72"><ArtifactView className="h-full" {...S.document} onClose={() => {}} /></div>],
  ["artifact-code", () => <div className="h-56"><ArtifactView className="h-full" {...S.code} onClose={() => {}} /></div>],
  ["context-meter", () => <ContextMeter {...S.context} />],
  ["usage-meter", () => <UsageMeter {...S.usage} format={(n) => `$${n.toFixed(2)}`} onRaise={() => {}} />],
  ["agent-picker", () => <AgentPicker agents={S.agents} value="general" onChange={said("agent")} />],
  ["party-picker", () => <PartyDemo />],
  ["setup-checklist", () => <SetupChecklist {...S.setup} onAction={said("setup")} onDismiss={said("setup-dismiss")} />],
  ["run-tree", () => <RunTree {...S.tree} />],
  ["thought-map", () => <ThoughtMap {...S.map} />],
  ["plan-gate", () => <PlanGate {...S.plan} onApprove={said("approve")} onReject={said("reject")} onDownload={said("plan-download")} />],
  ["cited-answer", () => <CitedAnswer {...S.cited} />],
  ["research-card", () => <ResearchCard {...S.research} />],
  ["workflow-list", () => <WorkflowList {...S.workflows} onToggle={said("toggle")} onOpen={said("open")} />],
  ["schedule-card", () => <div className="flex flex-col gap-3"><ScheduleCard {...S.schedule} paused={false} onPause={() => {}} onRunNow={() => {}} /><ScheduleCard {...S.schedule} paused onResume={() => {}} onRunNow={() => {}} /></div>],
  ["table-result", () => <TableResult data={S.table} />],
  ["chart-column", () => <TableResult data={S.table} chart={{ kind: "column", format: String }} defaultView="chart" />],
  ["chart-bar", () => <TableResult data={S.table} chart={{ kind: "bar", format: String }} defaultView="chart" />],
  ["picture-grid", () => <div className="max-w-[34rem]"><PictureGrid pictures={S.pictures} waiting={1} onDownload={() => {}} /></div>],
  ["question", () => <Question {...S.question} onSubmit={said("answer")} />],
  ["follow-ups", () => <FollowUps suggestions={S.next} onSelect={said("next")} />],
  ["queue", () => <Queue queue={S.queue} onChange={said("queue")} onSendNow={said("send-now")} />],
  ["recovery", () => <Recovery {...S.recovery} onRestart={said("restart")} />],
  ["stopped-line", () => <div className="flex flex-col gap-3"><StoppedLine reason="stopped" onContinue={() => {}} /><StoppedLine reason="length" onContinue={() => {}} /><StoppedLine reason="error" error="Slack turned the post away: the bot is not in #growth." onContinue={() => {}} /></div>],
  ["thinking", () => <div className="flex flex-col gap-3"><Thinking working label="Thinking" text={"Which libraries hold footage?\nThe fingerprints say three do."} /><Thinking working={false} label="Thought it through" text="Three libraries hold footage." /><Thinking working label="Reading the brief" /></div>],
  ["notify-when-done", () => <NotifyWhenDone state="running" title="Explore our data" storageKey="raea.gallery.notify" />],
  ["reply-actions", () => <div className="group/turn"><ReplyActions text="Copied from the gallery" onRetry={() => {}} /></div>],
  ["byline-and-files", () => <div className="flex flex-col items-end gap-2"><FileChips files={S.files} /><Byline actor={{ name: "ana", kind: "person" }} meta="2 min ago" /></div>],
  ["markdown", () => <Markdown text={S.markdown} className="ai-md" />],
  ["tool-call-card", () => <div className="flex flex-col gap-2"><ToolCallCard call={S.calls[0]} /><ToolCallGroup calls={S.calls} detail="Read the libraries · Read the fingerprints" /></div>],
]

class Safe extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null }
  static getDerivedStateFromError(e: unknown) { return { err: String(e).slice(0, 300) } }
  render() { return this.state.err ? <div className="text-[12px] text-destructive" data-broken>{this.state.err}</div> : this.props.children }
}
const Draw = ({ of }: { of: () => ReactNode }) => <>{of()}</>

export const names = ALL.map(([n]) => n)
export function gallery(el: Element, only?: string[]) {
  createRoot(el).render(
    <div className="ai-root">
      <div className="flex flex-col gap-10">
        {ALL.filter(([n]) => !only || only.includes(n)).map(([n, X]) => (
          <section key={n} data-kit={n} className="flex flex-col gap-3">
            <h3 className="font-mono text-[12px] text-muted-foreground">{n}</h3>
            <div className="relative min-h-10 max-w-[760px]"><Safe><Draw of={X} /></Safe></div>
          </section>
        ))}
      </div>
    </div>,
  )
}
