// A session's turns, drawn with the dashboard's own AI kit (src/kit). The dashboard's chat (board-simple/chats.js) keeps the
// session, its streams, its goal and its queue, and says what each tool call was in plain words; this draws what it
// hands over (TurnView), so the Agents page, Chat and Ideate's thread are one thread.
import { createElement, Fragment, useLayoutEffect, useRef, useState } from "react"
import { Markdown } from "@/components/ai/markdown"
import { CitedAnswer, PictureGrid, PlanGate, ResearchCard, ScheduleCard, WorkflowList } from "@/kit/cards"
import { TableResult } from "@/kit/results"
import { Byline, FileChips, FollowUps, NotifyWhenDone, Question, Queue, Recovery, ReplyActions, StoppedLine, Thinking, type FailedStep } from "@/kit/turn"
import { ToolCallCard, ToolCallGroup, type ToolCall } from "@/components/ai/tool-call-card"

/** a rule of a chat's goal, and whether the last check held it */
export interface AgentPlanStep { id: string; title: string; description?: string; status?: "done" | "failed" | "pending" }

export interface CallView {
  k: string
  /** what the call was, in plain words: "Read brief.md", "Ran the tests" (chats.js digestOf) */
  title: string
  family: string
  status: "in_progress" | "completed" | "failed"
  /** a few words beside the title: its language, how much it changed */
  note: string
  thought?: string
  input?: unknown
  output?: string
  error?: string
  /** the workspace's workflows, under a call that listed them: drawn as a list with each one's switch */
  workflows?: { id: string; kind: "schedule" | "webhook" | "event" | "manual"; name: string; detail: string; paused: boolean; at: string | null }[]
  /** a scheduled workflow this call made or changed: drawn as a card under it, with pause, resume and run now */
  schedule?: ScheduleView
}
export interface ScheduleView {
  id: string
  name: string
  note: string
  /** ISO time of the next run */
  at: string
  /** "+1d" | "+1w" | "+1m", or none for once */
  repeat: string | null
  paused: boolean
}
export type SegView =
  | { k: string; kind: "text"; text: string; live: boolean; sources?: { id: string; title: string; url: string }[] }
  | { k: string; kind: "think"; text: string; live: boolean }
  | { k: string; kind: "run"; title: string; live: boolean; calls: CallView[]; media: string; pictures?: { path: string; url: string | null }[]; graphs?: GraphView[]; research?: { query: string; sources: { id: string; title: string; url: string }[]; searches: number; reads: number } }
  | { k: string; kind: "ask"; step: string; summary: string; plan?: { title: string; steps: string[]; doc: string }; files?: string }
/** a swipe graph a run made or read, as kept now: opened beside the chat (chats.js dock) */
export interface GraphView { id: string; title: string; line: string; stage?: string }
export interface TurnView {
  avatar?: { tag: string; activity: string }
  k: string
  asked: string
  /** the names of the files that came with it */
  files?: string[]
  /** who asked, and when */
  who?: string
  meta: string
  /** what the agent offered to be asked next, and a choice it needs made (the last turn's are drawn as buttons) */
  next?: string[]
  ask?: { question: string; options: string[] } | null
  /** a turn that is the chat's goal being set or checked: one quiet line in place of the person's bubble */
  goal: string | null
  live: boolean
  segs: SegView[]
  working: string | null
  /** how it ended short of an answer: `stopped` by the person, `error`, `length` (cut short) */
  end: { bad: boolean; text: string; reason: "stopped" | "error" | "length" } | null
  /** the agent's words, for Copy */
  said: string
}
export interface ThreadProps {
  turns: TurnView[]
  /** the messages waiting for this turn to end */
  queue?: string[]
  onQueue?: (queue: string[]) => void
  /** stop the turn and send this one now */
  onSendNow?: (index: number) => void
  onRetry?: (turn: TurnView) => void
  /** send this as the next message: a follow-up picked, a question answered */
  onAsk?: (text: string) => void
  /** open a swipe graph beside the chat */
  onGraph?: (id: string) => void
  /** pause, resume or open a workflow from a list of them */
  onWorkflow?: (id: string, what: "pause" | "resume" | "open") => unknown
  /** the project's plan this chat waits on: approved (true), or notes to be written (false) */
  onDecide?: (approve: boolean) => void
  /** pick a stopped or failed turn up where it ended */
  onContinue?: (turn: TurnView) => void | Promise<void>
  onSchedule?: (id: string, what: "pause" | "resume" | "run") => void | Promise<void>
  /** the chat's goal as a checklist: the rules the agent wrote for it, and which of them the last check held */
  goal?: { title: string; steps: AgentPlanStep[] }
  /** goals met earlier in the chat, each drawn after the turn it was met on (`after`, a turn's k) */
  done?: { after: string; title: string; steps: AgentPlanStep[] }[]
  /** the chat's title, for the notice a long turn can leave when it ends in a tab nobody is looking at */
  title?: string
  /** called after each draw, for what the page wires by hand (a run's pictures, the queue's buttons) */
  onDrawn?: (el: HTMLElement) => void
}

const toCall = (c: CallView): ToolCall => ({
  id: c.k,
  name: c.family,
  title: c.title,
  status: c.status === "in_progress" ? "running" : c.status === "failed" ? "error" : "done",
  input: c.thought ? undefined : c.input,
  output: c.thought ?? c.output,
  errorText: c.error,
})

const REPEATS: Record<string, string> = { "+1d": "Every day", "+1w": "Every week", "+1m": "Every month" }
function Schedule({ v, on }: { v: ScheduleView; on?: ThreadProps["onSchedule"] }) {
  return <ScheduleCard name={v.name} note={v.note} repeats={(v.repeat && REPEATS[v.repeat]) || "Once"} at={v.at} paused={v.paused}
    onPause={on ? () => on(v.id, "pause") : undefined} onResume={on ? () => on(v.id, "resume") : undefined} onRunNow={on ? () => on(v.id, "run") : undefined} />
}

/* A table of data in an answer (counts by client, posts by format) is drawn as a result: sortable, copied as CSV, and
   charted when it's one name and its numbers. A table that carries links or formatting stays Markdown's, which keeps
   them; so does a small one, and anything still streaming. */
type Block = { kind: "md"; text: string } | { kind: "table"; head: string[]; rows: string[][] }
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim())
const plain = (c: string) => c.replace(/\*\*|__|`/g, "").replace(/\\\|/g, "|")
const num = (c: string) => { const m = /^[~≈]?\s*[$€£]?\s*(-?[\d,]+(?:\.\d+)?)\s*([kKmM%×x]?)$/.exec(plain(c)); if (!m) return null; const n = Number(m[1].replace(/,/g, "")); return Number.isFinite(n) ? n * ({ k: 1e3, K: 1e3, m: 1e6, M: 1e6 }[m[2]] ?? 1) : null }
export function blocksOf(text: string): Block[] {
  const lines = text.split("\n"), out: Block[] = []
  let md: string[] = []
  const flush = () => { if (md.join("").trim()) out.push({ kind: "md", text: md.join("\n") }); md = [] }
  for (let i = 0; i < lines.length; i++) {
    const sep = lines[i + 1]
    if (lines[i].includes("|") && sep && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(sep)) {
      let j = i + 2
      while (j < lines.length && lines[j].includes("|") && lines[j].trim()) j++
      const head = cells(lines[i]), rows = lines.slice(i + 2, j).map(cells)
      const rich = [head, ...rows].some((r) => r.some((c) => /\]\(|<[a-z]|!\[/i.test(c)))
      if (!rich && rows.length >= 4 && rows.every((r) => r.length === head.length)) { flush(); out.push({ kind: "table", head: head.map(plain), rows }); i = j - 1; continue }
    }
    md.push(lines[i])
  }
  flush()
  return out
}
const unit = (c: string) => /([kKmM%×x]|[$€£])/.exec(plain(c).replace(/[\d.,\s~≈-]/g, ""))?.[1] ?? ""
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  const numeric = head.map((_, c) => rows.every((r) => r[c] === "" || r[c] === "-" || r[c] === "—" || num(r[c]) !== null) && rows.some((r) => num(r[c]) !== null))
  // sorted by its number, shown as the agent wrote it (1.3×, ~502k, $40)
  const data = { title: head[0], head, rows: rows.map((r) => r.map(plain)), values: rows.map((r) => r.map((c, i) => (numeric[i] ? num(c) : null))), numeric }
  // one name and its numbers, every column of it, all in one unit: a chart is one click away
  const units = new Set(rows.flatMap((r) => r.slice(1).map(unit)))
  const chartable = !numeric[0] && numeric.slice(1).every(Boolean) && head.length >= 2 && head.length <= 4 && units.size === 1 && rows.length >= 3 && rows.length <= 24 && new Set(rows.map((r) => r[0])).size === rows.length
  const u = [...units][0] ?? ""
  return <TableResult data={data} chart={chartable ? { kind: rows.length > 8 ? "bar" : "column", format: (v) => (/[$€£]/.test(u) ? `${u}${v.toLocaleString()}` : `${v.toLocaleString()}${u}`) } : undefined} />
}

/** a swipe graph the run made or read (12-02, Shane: "a way to view a swipe graph from the chat view"): its name and
 *  how far it's got, and a press opens its map beside the chat */
const STAGE_WORD: Record<string, string> = { seeding: "Seeding", usable: "Usable", proven: "Proven" }
const GLYPH = [0, 1, 0, 2, 0, 1, 0, 0, 2]
function GraphCard({ g, onOpen }: { g: GraphView; onOpen?: (id: string) => void }) {
  return (
    <button type="button" data-testid="chat-graph" onClick={() => (onOpen ? onOpen(g.id) : void (location.hash = `#/swipe/${encodeURIComponent(g.id)}`))}
      className="group flex w-full max-w-[26rem] cursor-pointer items-center gap-3 rounded-xl border-0 bg-card p-2.5 pr-3.5 text-left shadow-[0_0_0_1px_var(--border)] transition-shadow duration-150 hover:shadow-[0_0_0_1px_color-mix(in_oklab,var(--foreground)_18%,transparent),0_2px_8px_-3px_rgba(0,0,0,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transition-none">
      <span aria-hidden="true" className="grid size-10 flex-none grid-cols-3 gap-[3px] rounded-lg bg-muted p-[7px]">
        {GLYPH.map((v, i) => <span key={i} className={v === 2 ? "rounded-[2px] bg-emerald-500/75" : v === 1 ? "rounded-[2px] bg-foreground/25" : "rounded-[2px] bg-foreground/10"} />)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium text-foreground">{g.title}</span>
        <span className="truncate text-xs text-muted-foreground">{g.line}{g.stage ? ` · ${STAGE_WORD[g.stage] ?? g.stage}` : ""}</span>
      </span>
      <span className="flex-none text-xs font-medium text-muted-foreground group-hover:text-foreground">Open</span>
    </button>
  )
}

function Seg({ s, onSchedule, onWorkflow, onDecide, onGraph }: { s: SegView; onSchedule?: ThreadProps["onSchedule"]; onWorkflow?: ThreadProps["onWorkflow"]; onDecide?: ThreadProps["onDecide"]; onGraph?: ThreadProps["onGraph"] }) {
  // what the person opened or closed on a run stays so while it works and once it ends: open while it works otherwise
  const [chosen, setChosen] = useState<boolean | undefined>()
  if (s.kind === "text") {
    const blocks = s.live ? null : blocksOf(s.text)
    // an answer that names the pages it rests on: its [n] marks open their page, and the pages are listed over it.
    // The marks count from 1 in the list's order, so the sources are put in the order of their numbers.
    if (s.sources?.length && !s.live && !/```|^\s*\|.*\|\s*$/m.test(s.text)) {
      const max = Math.max(...s.sources.map((x) => +x.id))
      const byNumber = Array.from({ length: max }, (_, i) => s.sources!.find((x) => +x.id === i + 1) ?? { id: `none${i}`, title: "Not given" })
      return <div data-testid="chat-cited"><CitedAnswer title="From the web" text={s.text} sources={byNumber} /></div>
    }
    if (!blocks || !blocks.some((b) => b.kind === "table")) return <Markdown text={s.text} streaming={s.live} className="ai-md" />
    return <div className="flex flex-col gap-3">{blocks.map((b, i) => (b.kind === "md" ? <Markdown key={i} text={b.text} className="ai-md" /> : <div key={i} data-testid="chat-table"><Table head={b.head} rows={b.rows} /></div>))}</div>
  }
  if (s.kind === "think") return <Thinking working={s.live} label={s.live ? "Thinking" : "Thought it through"} text={s.text || undefined} />
  if (s.kind === "run") {
    const calls = s.calls.map(toCall)
    return (
      <div className="flex flex-col gap-2">
        {/* a run that is mostly reading the web says what it's looking for and where it has read, while it reads (settled,
            the card is mostly air: the run's own rows name each page) */}
        {s.research && s.live ? <div data-testid="chat-research"><ResearchCard query={s.research.query} sources={s.research.sources} steps={[
          { label: s.research.searches === 1 ? "Searched once" : `Searched ${s.research.searches} times`, done: true },
          { label: s.research.reads ? `Reading pages: ${s.research.reads} so far` : "Reading pages", done: false },
        ]} /></div> : null}
        {/* a run is open while it works and folds to its one line once it's settled, unless the person opened or closed it */}
        {calls.length === 1 ? <ToolCallCard call={calls[0]} summary={note(s.calls)} open={chosen} onOpenChange={setChosen} /> : <ToolCallGroup calls={calls} detail={s.title} summary={note(s.calls)} open={chosen ?? (s.live ? true : undefined)} onOpenChange={setChosen} />}
        {s.calls.filter((c) => c.schedule).map((c) => <Schedule key={c.schedule!.id} v={c.schedule!} on={onSchedule} />)}
        {s.graphs?.map((g) => <GraphCard key={g.id} g={g} onOpen={onGraph} />)}
        {/* the workflows a call listed, as they are now (the last such call's: a run may list them more than once) */}
        {!s.live && s.calls.findLast((c) => c.workflows?.length) ? (
          <div data-testid="chat-workflows"><WorkflowList title="Workflows" workflows={s.calls.findLast((c) => c.workflows?.length)!.workflows!.map((w) => ({ id: w.id, kind: w.kind, name: w.name, detail: w.detail, on: !w.paused, at: w.at ?? undefined }))}
            onToggle={onWorkflow ? (w, on) => onWorkflow(w.id, on ? "resume" : "pause") : undefined} onOpen={onWorkflow ? (w) => onWorkflow(w.id, "open") : undefined} /></div>
        ) : null}
        {/* the pictures a run made, from its folder: opened large, and saved, where they're read */}
        {s.pictures?.length ? (
          <div data-testid="chat-pictures" className="w-full max-w-[34rem]"><PictureGrid waiting={s.pictures.filter((x) => !x.url).length}
            pictures={s.pictures.filter((x) => x.url).map((x) => ({ id: x.path, url: x.url!, alt: x.path.split("/").pop() }))}
            onDownload={(im) => { const a = document.createElement("a"); a.href = im.url; a.download = im.alt ?? "picture"; a.click() }} /></div>
        ) : null}
        {s.media ? <div dangerouslySetInnerHTML={{ __html: s.media }} /> : null}
      </div>
    )
  }
  // a project's plan that waits on this person now: read and approved here (notes are written
  // on the project, where its review is)
  if (s.plan && onDecide) return (
    <div data-testid="chat-gate"><PlanGate title={s.step || "Plan"} name={s.plan.title} summary={s.summary || undefined} steps={s.plan.steps}
      onDownload={() => { const a = document.createElement("a"); a.href = "data:text/markdown;charset=utf-8," + encodeURIComponent(s.plan!.doc); a.download = "plan.md"; a.click() }}
      onApprove={() => onDecide(true)} onReject={() => onDecide(false)} />{s.files ? <div dangerouslySetInnerHTML={{ __html: s.files }} /> : null}</div>
  )
  return (
    <div className="rounded-xl bg-card px-4 py-3 shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_1px_2px_-1px_rgba(0,0,0,0.06)]">
      <div className="flex items-center gap-2 text-[13px]"><span className="size-1.5 rounded-full bg-[var(--accent)]" /><b className="font-medium">Waiting on you</b><span className="text-muted-foreground">{s.step}</span></div>
      {s.summary ? <Markdown text={s.summary} className="ai-md mt-2" /> : null}
      {/* what the stop handed over: each file's picture and name, opened in the project's review beside the chat */}
      {s.files ? <div dangerouslySetInnerHTML={{ __html: s.files }} /> : null}
    </div>
  )
}

/** each call's note, by its id: the row would otherwise show the start of its arguments' JSON */
const note = (calls: CallView[]) => (call: ToolCall) => calls.find((c) => c.k === call.id)?.note ?? ""
const firstLine = (t: string) => { const l = t.split(/\n|(?<=[.!?])\s/)[0] ?? ""; return l.length > 90 ? `${l.slice(0, 89)}…` : l }

/** a file's kind from its name, for the mark its chip is drawn with */
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", pdf: "application/pdf", csv: "text/csv", md: "text/markdown", txt: "text/plain", json: "application/json", zip: "application/zip" }
const typeOf = (name: string) => TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream"

/** why a turn failed, in plain words; the agent's own are kept under "Show response" */
function plainly(text: string): string {
  if (/socket closed|socket failed|WebSocket disconnected|connection (was )?lost|ECONNRESET/i.test(text)) return "The connection to the agent's computer dropped before it finished."
  if (/Durable Object reset|code was updated|bot restarted|cut off when raea cloud/i.test(text)) return "raea cloud was updated while this ran, which cut it off."
  return text
}

/** a turn that failed part-way through its work, as the one step it stopped in. Its calls are in the list above it
 *  already (which ran, which failed), so they aren't told again here as "steps" (12-02, Shane: "lots of repetitive
 *  components showing up that are very confusing": the calls, "step 7 of 8", "Then Social accounts") */
function failedAt(t: TurnView): FailedStep[] | null {
  if (!t.end?.bad) return null
  const calls = t.segs.flatMap((s) => (s.kind === "run" ? s.calls : []))
  if (calls.length < 2) return null
  const last = calls.at(-1)!
  const during = last.status === "failed" || last.status === "in_progress"
  const said = plainly(t.end.text)
  const detail = [said === t.end.text ? "" : t.end.text, during ? last.error || "" : ""].filter(Boolean).join("\n\n")
  return [{ id: "end", title: during ? `Stopped during ${last.title}` : "Stopped while writing the answer", error: said, detail: detail || undefined }]
}

function Turn({ t, onRetry, onContinue, onSchedule, onWorkflow, onDecide, notify, onAsk, onGraph }: { t: TurnView; onGraph?: ThreadProps["onGraph"]; onDecide?: ThreadProps["onDecide"]; onWorkflow?: ThreadProps["onWorkflow"]; onAsk?: (text: string) => void; onRetry?: (t: TurnView) => void; onContinue?: ThreadProps["onContinue"]; onSchedule?: ThreadProps["onSchedule"]; notify?: string }) {
  return (
    <div className="flex flex-col gap-4" data-testid="chat-turn">
      {t.goal ? (
        <div className="self-center text-[12px] text-muted-foreground" data-testid="chat-goal-line">{t.goal}</div>
      ) : t.asked ? (
        <div className="flex flex-col items-end gap-1" data-testid="chat-you">
          <div className="max-w-[80%] rounded-2xl rounded-br-md bg-muted px-3.5 py-2 text-[14.5px] leading-relaxed whitespace-pre-wrap break-words">{t.asked}</div>
          {t.files?.length ? <div data-testid="chat-files" className="w-[min(80%,26rem)]"><FileChips files={t.files.map((name, i) => ({ id: String(i), name, mediaType: typeOf(name) }))} /></div> : null}
          {t.who ? <Byline actor={{ name: t.who, kind: "person" }} meta={t.meta} /> : t.meta ? <span className="pr-1 text-[11.5px] text-muted-foreground">{t.meta}</span> : null}
        </div>
      ) : null}
      {t.segs.length || t.working || t.end ? (
        <div className="flex items-start gap-2">
          {t.avatar && createElement(t.avatar.tag, { activity: t.avatar.activity, size: 32, "aria-hidden": true })}
          <div className="group/turn flex min-w-0 flex-1 flex-col gap-3" data-testid="chat-agent" data-turn={t.k}>
            {t.segs.map((s) => <Seg key={s.k} s={s} onSchedule={onSchedule} onWorkflow={onWorkflow} onDecide={onDecide} onGraph={onGraph} />)}
            {t.working && t.avatar ? <span role="status" className="motion-safe:sr-only">{t.working}…</span>
              : t.working ? <Thinking working label={t.working.replace(/…$/, "")} /> : null}
            {t.end ? (
              <div data-testid="chat-end">
                {failedAt(t) ? (
                  // a turn that failed part-way through its work: which steps were done and which it stopped at
                  <div data-testid="chat-recovery"><Recovery title="This reply failed" steps={failedAt(t)!} onRestart={onRetry ? () => onRetry(t) : undefined} /></div>
                ) : (
                  <StoppedLine reason={t.end.reason} error={t.end.bad ? t.end.text : undefined} onContinue={onContinue ? () => onContinue(t) : undefined} />
                )}
              </div>
            ) : null}
            {/* kept through the turn's end, which is when it speaks; out of sight once it has */}
            {notify !== undefined ? <div className={t.live ? "" : "hidden"}><NotifyWhenDone state={t.live ? "running" : t.end?.bad ? "failed" : "done"} title={notify || "The chat"} summary={t.said.slice(0, 140)} storageKey="raea.chat.notify" /></div> : null}
            {onAsk && !t.live && t.ask ? (
              <div data-testid="chat-ask"><Question title="A choice to make" question={t.ask.question} options={t.ask.options} onSubmit={onAsk} /></div>
            ) : null}
            {onAsk && !t.live && !t.ask && t.next?.length ? <div data-testid="chat-next"><FollowUps suggestions={t.next} onSelect={onAsk} /></div> : null}
            {!t.live && t.said ? <ReplyActions text={t.said} onRetry={onRetry && t.asked && !t.goal ? () => onRetry(t) : undefined} /> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** the goal in the thread: one quiet line (the composer's own row says where it stands), its checks a click away */
function GoalLine({ g, testid }: { g: { title: string; steps: AgentPlanStep[] }; testid: string }) {
  const [open, setOpen] = useState(false)
  const n = g.steps.length, passed = g.steps.filter((x) => x.status === "done").length
  const met = /met$/.test(g.title), paused = /paused$/.test(g.title)
  const failed = g.steps.filter((x) => x.status === "failed").map((x) => x.title)
  const said = met ? `${n === 1 ? "its check passes" : `all ${n} checks pass`}` : `${passed} of ${n} checks pass${failed.length ? ` · ${failed.join(", ")} not yet` : ""}`
  const mark = (status?: string) => status === "done"
    ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-600"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
    : status === "failed"
      ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-amber-600"><circle cx="12" cy="12" r="8" /></svg>
      : <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="opacity-50"><circle cx="12" cy="12" r="8" /></svg>
  return (
    <div data-testid={testid} className="text-[12.5px] text-muted-foreground">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 text-left hover:text-foreground">
        <span className={met ? "inline-flex text-emerald-600" : paused ? "inline-flex text-amber-600" : "inline-flex"}>
          {met ? <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>
            : <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>}
        </span>
        <span className="font-medium text-foreground/80">{g.title}</span>
        <span className="truncate">· {said}</span>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 opacity-60 transition-transform ${open ? "rotate-90" : ""}`}><path d="m9 6 6 6-6 6" /></svg>
      </button>
      {open ? (
        <ul className="mt-1 ml-[21px] flex flex-col gap-1">
          {g.steps.map((x) => (
            <li key={x.id} className="flex min-w-0 items-center gap-2">
              <span className="inline-flex shrink-0">{mark(x.status)}</span>
              <span className="shrink-0 text-foreground/80">{x.title}</span>
              {x.description ? <span className="min-w-0 truncate font-mono text-[11.5px] opacity-70" title={x.description}>{x.description}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export function Thread({ onGraph, onWorkflow, onDecide, onAsk, goal, done, turns, queue, onQueue, onSendNow, onRetry, onContinue, onSchedule, title, onDrawn }: ThreadProps) {
  const ref = useRef<HTMLDivElement>(null)
  // the notice is offered on a turn seen working here, and stays through its end (that's when it speaks)
  const watched = useRef<string | null>(null)
  const last = turns.at(-1)
  if (last?.live) watched.current = last.k
  useLayoutEffect(() => { if (ref.current) onDrawn?.(ref.current) })
  return (
    <div ref={ref} className="ai-root">
      <div className="flex flex-col gap-7">
        {turns.map((t, i) => (
          <Fragment key={t.k}>
            <Turn t={t} onRetry={onRetry} onContinue={i === turns.length - 1 ? onContinue : undefined} onAsk={i === turns.length - 1 ? onAsk : undefined} onDecide={i === turns.length - 1 ? onDecide : undefined} onWorkflow={onWorkflow} onGraph={onGraph} onSchedule={onSchedule} notify={t === last && watched.current === t.k ? title ?? "" : undefined} />
            {done?.filter((g) => g.after === t.k).map((g, n) => <GoalLine key={n} g={g} testid="chat-goal-done" />)}
          </Fragment>
        ))}
        {goal ? <GoalLine g={goal} testid="chat-goal-plan" /> : null}
        {queue?.length ? (
          <div data-testid="chat-queued">
            <Queue queue={queue} onChange={(q) => onQueue?.(q)} onSendNow={onSendNow} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
