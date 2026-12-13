import { hostUrl, WEB } from "@/host"
import { lighten } from "./lighten"
import type { Launch } from "@/model/types"
import { agentCommand, commandsIn, rememberedCommands } from "@/ui/commands"
import { commandOf, turnFailed, type ContentBlock, type FeedTool, type SessionUpdate } from "./protocol"
import type { Posted } from "./post"
import type { WhiteboardWrite } from "@/whiteboard/tools"
import type { Changes } from "@/whiteboard/flowTypes"
import type { CommentTaskInput } from "@/model/tasks"
import { workspaceNameOf } from "@/model/workspace"
import type { ShareTool } from "@/share/agent"
import type { PlanTool } from "@raea/task"
import { editorEdit, editorSelection, type EditorEdit } from "@/compositions/selection"
import { followedOf, ownWords, tellOutside, type Tellable } from "@/chat/tell"

// A live ACP session as the agent view sees it: updates to fold, a prompt to send, a cancel. An agent with a launch
// spec rides the feed's host, which launches it over stdio and relays its session here (host/acp: the bridge). The
// fixtures' agents, which have none, run a scripted stand-in that says it is one.

export interface AcpSession {
  readonly updates: SessionUpdate[]
  readonly busy: boolean
  /** live: relayed from a real agent; scripted: the stand-in */
  readonly live: boolean
  /** where the connection is: opening, open, or what stopped it */
  readonly state: { kind: "opening" | "open" | "closed"; agent?: string; error?: string } | { kind: "login"; url: string; code?: string; expires?: number }
  /** permissions the agent is waiting on */
  readonly asks: Ask[]
  answer(id: string, option?: string): void
  subscribe(fn: () => void): () => void
  /** sends the person's words; `message` is the feed message they came from (a MessageItem), carried on the prompt's
   *  text so its turn can be found again: its state and reply in the feed, and the chat opened at it */
  prompt(text: string, message?: string): void
  /** the feed messages it holds until the running turn ends: sent, not yet delivered (src/feed/messages.ts) */
  readonly waiting?: readonly string[]
  /** what the person sent while a turn ran, not yet given to the agent, in the order it goes */
  readonly queued: readonly Queued[]
  /** the queued wait for a Send: the person stopped the turn they were waiting on, so they don't start it again alone */
  readonly held: boolean
  /** the message sent last is still on its way to the agent (its connection opening, the project's context gathered) */
  readonly sending: boolean
  /** a queued message sent now: the running turn is stopped and it goes out next (or now, when nothing runs) */
  sendNow(id: string): void
  /** a queued message taken back before it went out: its words, for the composer */
  unqueue(id: string): string | undefined
  /** the person stopped the turn that's running or last ran (cancel while busy), until the next turn starts: the feed
   *  reads that turn as stopped, not done, and a Stop already pressed as stopping */
  readonly stopped: boolean
  cancel(): void
  /** updates the feed relays from outside the conversation: a note sent from an item, and the agent's answer to it */
  push(u: SessionUpdate): void
  /** what the session said and did before this page opened it (host/sessions.ts), put ahead of what it has now; a live
   *  agent is handed a recap of it with its next message, so it carries on */
  restore(earlier: SessionUpdate[]): void
  /** the chat moved to another project (shell/Sidebar.tsx moveSession): its agent's next turn runs there */
  moveTo?(project: string): void
  /** the agent stopped outright (shell/StopOnArchive.tsx): the turn it's on, its process, and what it left running
   *  with it; a later message starts it again */
  halt?(): void
}

/** A permission an agent asks for (session/request_permission): what it wants to run, and the answers it offers. */
export interface Ask {
  id: string
  title: string
  options: { optionId: string; name: string; kind: string }[]
}

/** What the feed's tools do when an agent calls them. feedPost's input comes from the host with the file already
 *  where the page serves it (media) and its duration. */
export interface FeedToolHost {
  feedPost?(input: Posted): { item: string } | Promise<{ item: string }>
  /** sets an item's own tags (the Table's columns and exports) */
  itemTags?(input: { item: string; tags: string[] }): { item: string; tags: string[] } | Promise<{ item: string; tags: string[] }>
  /** marks the person's comments on an item working or done (docs/review.feature R3) */
  commentTask?(input: CommentTaskInput): { item: string; comments: string[]; state: string } | Promise<{ item: string; comments: string[]; state: string }>
  feedPropose?(input: { type: string; title: string; why?: string }): { item: string }
  brief?(): string
  items?(): unknown[] | Promise<unknown[]>
  whiteboardRead?(input: { board: string }): Promise<unknown>
  whiteboardWrite?(input: WhiteboardWrite): Promise<unknown>
  flowBoard?(input: { workflow: string; title: string }): Promise<unknown>
  flowWrite?(input: { board: string } & Changes): Promise<unknown>
  flowRun?(input: { board: string }): Promise<unknown>
  /** a workspace session's (Chat): the workspace, its configuration page, and new channels */
  workspaceRead?(): unknown
  channelCreate?(about: string): { channel: string }
  /** review links and the project's collaborators (src/share/agent.ts), refused by the host unless the person allows it */
  share?(tool: ShareTool, input: Record<string, unknown>): Promise<unknown>
  /** the project's plan, brief.ts's `plan` (raea docs/plan.feature PL5): read, and its tasks added, changed and closed by id */
  plan?(tool: PlanTool, input: Record<string, unknown>): Promise<unknown>
}

/** The person's words as a prompt's text block, with the feed message they came from when there is one. */
/** The person's words in the thread; `steered` when they went into a turn already running (transcript.ts makes each
 *  its own message there, though no answer came between them) */
const userText = (text: string, message?: string, steered?: boolean): ContentBlock =>
  message || steered ? { type: "text", text, _meta: { raea: { ...(message && { message }), ...(steered && { steered: true }) } } } : { type: "text", text }

const chunk = (s: string) => s.match(/.{1,14}(\s|$)|.+/g) ?? [s]

/** The items a turn posted to the feed, said once the turn ends (Shane 11-09: "components that show up in the chat feed
 *  for any feed items that get published at its finish"): a raea_posted update, kept with the session's other updates
 *  (host/sessions.ts) so the cards come back after a reload. */
class PostedThisTurn {
  private items: string[] = []
  /** a tool's answer: an item it posted, if it says one */
  add(out: unknown) {
    const item = (out as { item?: unknown } | undefined)?.item
    if (typeof item === "string" && !this.items.includes(item)) this.items.push(item)
  }
  /** the turn ended: its update, if it posted anything */
  end(): SessionUpdate | undefined {
    if (!this.items.length) return undefined
    const items = this.items
    this.items = []
    return { sessionUpdate: "raea_posted", items }
  }
}

/** A message the person sent while the agent was on a turn, waiting for it to end. */
export interface Queued {
  id: string
  text: string
  /** the feed message it came from (a MessageItem) */
  message?: string
}

/** What the person sent while a turn ran (Shane 11-15: "there's no clue that when i send a message it's waiting to be
 *  delivered or delivered or what"). An agent takes one turn at a time, so each waits here, in the thread at once,
 *  and goes out when the turn before it ends, in order. Send now puts one first and stops the turn; Take back gives its
 *  words back. A Stop holds them: they wait for a Send rather than start the agent again by themselves. */
class Outbox {
  items: Queued[] = []
  held = false
  private n = 0
  add(text: string, message?: string) {
    this.items = [...this.items, { id: `queued-${++this.n}`, text, message }]
  }
  /** `id` first, and nothing held: it goes next */
  first(id: string) {
    const q = this.items.find((x) => x.id === id)
    if (!q) return false
    this.items = [q, ...this.items.filter((x) => x !== q)]
    this.held = false
    return true
  }
  take(id: string) {
    const q = this.items.find((x) => x.id === id)
    this.items = this.items.filter((x) => x !== q)
    if (!this.items.length) this.held = false
    return q?.text
  }
  /** what to send now that a turn has ended (none while held): everything that waited, as one message (Shane 11-16:
   *  "notes left dont batch together", each was a turn of its own), up to one sent from a feed message, which goes
   *  as itself so its reply is threaded on it */
  next(): Queued | undefined {
    if (this.held || !this.items.length) return undefined
    const [q] = this.items
    if (q.message) return ((this.items = this.items.slice(1)), q)
    const n = this.items.findIndex((x) => x.message)
    const batch = n < 0 ? this.items : this.items.slice(0, n)
    this.items = this.items.slice(batch.length)
    return batch.length === 1 ? q : { ...q, text: batch.map((x) => x.text).join("\n\n") }
  }
  get waiting() {
    return this.items.flatMap((p) => (p.message ? [p.message] : []))
  }
}

class ScriptedSession implements AcpSession {
  updates: SessionUpdate[]
  busy = false
  stopped = false
  // a stand-in's message is with it at once
  readonly sending = false
  private outbox = new Outbox()
  get queued() {
    return this.outbox.items
  }
  get held() {
    return this.outbox.held
  }
  get waiting() {
    return this.outbox.waiting
  }
  sendNow(id: string) {
    if (!this.outbox.first(id)) return
    if (this.busy) return this.end(true)
    const q = this.outbox.next()
    if (q) this.prompt(q.text, q.message)
  }
  unqueue(id: string) {
    const t = this.outbox.take(id)
    this.subs.forEach((f) => f())
    return t
  }
  private posted = new PostedThisTurn()
  readonly live = false
  readonly state = { kind: "open" as const }
  readonly asks: Ask[] = []
  answer() {}
  private subs = new Set<() => void>()
  private timers: number[] = []
  private seq = 0
  /** the stand-in's subagents still running, oldest first */
  private subagents: string[] = []
  private agent: { id: string; name: string; project: string }
  private host: FeedToolHost
  constructor(seed: SessionUpdate[], agent: { id: string; name: string; project: string }, host: FeedToolHost, context?: () => Promise<{ uri: string; text: string }>) {
    this.updates = [...seed]
    this.agent = agent
    this.host = host
    // the session opens by handing the agent its project's context (`raea context`), before anything is asked of it
    context?.().then(
      (c) => {
        // first in the session, ahead of the recorded turns: it is what the agent read before any of them
        this.updates = [{ sessionUpdate: "user_message_chunk", content: { type: "resource", resource: { uri: c.uri, text: c.text, mimeType: "text/markdown" } } }, ...this.updates]
        this.subs.forEach((f) => f())
      },
      () => {},
    )
  }
  subscribe(fn: () => void) {
    this.subs.add(fn)
    return () => void this.subs.delete(fn)
  }
  push(u: SessionUpdate) {
    this.emit(u)
  }
  restore(earlier: SessionUpdate[]) {
    // ahead of what it has, but behind the context it opened with (read before any of it): a stretch read back later
    // (the chat taken back) went in after the context, and its first turn took the context into it
    const u = this.updates[0]
    const lead = u?.sessionUpdate === "user_message_chunk" && u.content.type === "resource" ? 1 : 0
    // what it ran then ran in a process that's gone: nothing of it runs now (src/agent/running.ts)
    this.updates = [...this.updates.slice(0, lead), ...earlier, ENDED, ...this.updates.slice(lead)]
    this.subs.forEach((f) => f())
  }
  private emit(u: SessionUpdate) {
    this.updates = [...this.updates, u]
    this.subs.forEach((f) => f())
  }
  private run(steps: (() => void)[]) {
    this.busy = true
    this.subs.forEach((f) => f())
    steps.forEach((s, i) => this.timers.push(window.setTimeout(s, 60 * (i + 1))))
    this.timers.push(
      window.setTimeout(() => {
        this.busy = false
        const p = this.posted.end()
        if (p) this.updates = [...this.updates, p]
        this.subs.forEach((f) => f())
        this.sendQueued()
      }, 60 * (steps.length + 1)),
    )
  }
  private say(kind: "agent_message_chunk" | "agent_thought_chunk", text: string) {
    return chunk(text).map((t) => () => this.emit({ sessionUpdate: kind, content: { type: "text", text: t } }))
  }
  prompt(text: string, message?: string): void {
    // one turn at a time, as a real agent takes them: what's sent meanwhile waits for it (Outbox)
    if (this.busy || this.outbox.items.length) {
      this.outbox.add(text, message)
      this.outbox.held = false
      if (this.busy) return void this.subs.forEach((f) => f())
      const q = this.outbox.next()!
      return this.prompt(q.text, q.message)
    }
    // busy before the prompt shows, as a bridged session is, so nothing reads its turn as already over
    this.busy = true
    this.stopped = false
    this.emit({ sessionUpdate: "user_message_chunk", content: userText(text, message) })
    // a slash command: the stand-in runs it as Claude runs a local one (/compact, /model): nothing comes back but the
    // turn's end
    if (commandOf(text)) return this.run([])
    // raea's /goal asking for a check (chat/goal.ts): the stand-in says it's met, as a real agent does once it is
    if (text.startsWith("[raea /goal] Check")) return this.run(this.say("agent_message_chunk", "GOAL MET: the stand-in checked it against what it did."))
    if (text.startsWith("[raea /goal]")) return this.run(this.say("agent_message_chunk", "Working toward the goal. (A stand-in: a real agent works on it here.)"))
    // "take your time": a long turn, as a real agent's: 3 s before it says anything, 6 s in all, so the message it's on
    // is seen delivered and what's sent meanwhile is seen waiting (Queued.tsx)
    if (/\btake your time\b/i.test(text)) return this.run([...Array.from({ length: 50 }, () => () => {}), ...this.say("agent_thought_chunk", "Working through it slowly."), ...Array.from({ length: 50 }, () => () => {}), ...this.say("agent_message_chunk", "Done, slowly.")])
    // "run CMD in the background" / "stop bg-N": a shell left running, as Claude Code's Bash run_in_background leaves
    // one, and stopped by its id (agent/running.ts reads both)
    // "start a subagent to X": a subagent in a session of its own, as Claude's adapter says it (subagent_spawned), until
    // "the subagent is done" (subagent_state_update); its own work stays in its session
    const subagent = /\bstart a subagent to (.+?)\.?$/i.exec(text)
    if (subagent) {
      const id = `sub-${++this.seq}`
      this.subagents.push(id)
      return this.run([() => this.emit({ sessionUpdate: "subagent_spawned", subagentSessionId: id, name: subagent[1], task: subagent[1] }), ...this.say("agent_message_chunk", `A subagent is on it (${id}).`)])
    }
    if (/\bthe subagent is done\b/i.test(text) && this.subagents.length) {
      const id = this.subagents.shift()!
      return this.run([() => this.emit({ sessionUpdate: "subagent_state_update", subagentSessionId: id, state: "completed" }), ...this.say("agent_message_chunk", "It's back.")])
    }
    const bg = /\brun (.+?) in the background\b/i.exec(text)
    if (bg) {
      const id = `tc-${++this.seq}`
      const shell = `bg-${this.seq}`
      const said = [{ type: "content" as const, content: { type: "text", text: `Command running in background with ID: ${shell}` } }]
      return this.run([
        () => this.emit({ sessionUpdate: "tool_call", toolCallId: id, title: "Bash", kind: "execute", status: "completed", rawInput: { command: bg[1], run_in_background: true }, content: said }),
        ...this.say("agent_message_chunk", `Started \`${bg[1]}\` in the background (${shell}).`),
      ])
    }
    // "look at /abs/a.png /abs/b.png": the stand-in reads each picture, as Claude's Read does (agent/media.ts shows them)
    const looks = /\blook at\b/i.test(text) ? [...text.matchAll(/(\/\S+\.(?:png|jpe?g|webp|gif))/gi)].map((m) => m[1]) : []
    if (looks.length)
      return this.run([
        ...looks.map((file) => {
          const id = `tc-${++this.seq}`
          return () => this.emit({ sessionUpdate: "tool_call", toolCallId: id, title: `Read ${file}`, kind: "read", status: "completed", rawInput: { file_path: file } })
        }),
        ...this.say("agent_message_chunk", looks.length === 1 ? "Looked at it." : `Looked at all ${looks.length}.`),
      ])
    const kill = /\bstop (bg-\d+)\b/i.exec(text)
    if (kill) {
      const id = `tc-${++this.seq}`
      return this.run([() => this.emit({ sessionUpdate: "tool_call", toolCallId: id, title: "KillShell", kind: "execute", status: "completed", rawInput: { shell_id: kill[1] } }), ...this.say("agent_message_chunk", `Stopped ${kill[1]}.`)])
    }
    // "post the artifact /abs/file.tsx": the stand-in posts it with feed_post, as a live agent would after writing it
    const artifact = /\bartifact\b[^/]*(\/\S+\.tsx)/i.exec(text)
    if (artifact && this.host.feedPost) {
      const id = `tc-${++this.seq}`
      const input = { type: "artifact", title: text.match(/\btitled? "([^"]+)"/i)?.[1] ?? "An artifact", source: artifact[1], ask: "Try it and send me what you pick." }
      this.run([
        () => this.emit({ sessionUpdate: "tool_call", toolCallId: id, title: `feed_post ${input.title}`, kind: "other", status: "in_progress", rawInput: { ...input, file: artifact[1] } }),
        () =>
          void Promise.resolve(this.host.feedPost!(input)).then(({ item }) => {
            this.posted.add({ item })
            this.emit({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed", rawOutput: { item } })
          }),
        ...this.say("agent_message_chunk", `Posted the artifact **${input.title}**. It's in the feed.`),
      ])
      return
    }
    const plan = /\b(plan|propose)\b/i.test(text) && this.host.feedPropose
    if (!plan) {
      this.run([
        ...this.say("agent_thought_chunk", "No ACP bridge in this build, so this reply is scripted."),
        ...this.say("agent_message_chunk", `This is a stand-in for ${this.agent.name}. When the feed's host relays a real ACP session, the agent answers here. Ask me to plan something to see a feed tool call.`),
      ])
      return
    }
    const title = text.match(/(?:plan|propose)\s+(?:a |an )?(.+?)[.!?]*$/i)?.[1]?.trim() || "Next cut"
    const type = /\b(still|frame|image|look)\b/i.test(text) ? "look" : /\b(music|audio|sound)\b/i.test(text) ? "listen" : "watch"
    const id = `tc-${++this.seq}`
    // a plan as an agent sets one (ACP), so the feed's bubble has todos to show (SessionBubble)
    const steps = (now: number) => ({ sessionUpdate: "plan" as const, entries: [`Propose "${title}"`, "Wait for your yes"].map((content, i) => ({ content, priority: "medium" as const, status: i < now ? ("completed" as const) : i === now ? ("in_progress" as const) : ("pending" as const) })) })
    this.run([
      () => this.emit(steps(0)),
      ...this.say("agent_thought_chunk", `Proposing "${title}" as a ${type} item for the person to accept before I make it.`),
      () => this.emit({ sessionUpdate: "tool_call", toolCallId: id, title: `feed_propose ${title}`, kind: "other", status: "in_progress", rawInput: { type, title } }),
      () => {
        const { item } = this.host.feedPropose!({ type, title })
        this.posted.add({ item })
        this.emit({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed", rawOutput: { item } })
      },
      () => this.emit(steps(2)),
      ...this.say("agent_message_chunk", `Planned **${title}**. It waits in the feed for your yes.`),
    ])
  }
  cancel() {
    // the person's Stop: what waited for this turn waits for a Send
    if (this.busy && this.outbox.items.length) this.outbox.held = true
    this.end(false)
  }
  moveTo(project: string) {
    this.agent = { ...this.agent, project }
  }
  halt() {
    this.cancel()
  }
  /** the turn stopped; with `next`, the queued one put first goes out now */
  private end(next: boolean) {
    this.timers.forEach(clearTimeout)
    this.timers = []
    if (this.busy) this.stopped = true
    this.busy = false
    this.subs.forEach((f) => f())
    if (next) this.sendQueued()
  }
  private sendQueued() {
    const q = this.outbox.next()
    if (q) this.prompt(q.text, q.message)
  }
}

/** A real agent's session, relayed by the feed's host: its events over server-sent events, the page's side as posts.
 *  The connection opens on the first prompt, so viewing an agent never starts one. The first prompt carries the
 *  project's context. */
class BridgedSession implements AcpSession {
  updates: SessionUpdate[]
  busy = false
  stopped = false
  sending = false
  private outbox = new Outbox()
  /** the agent takes a message into the turn it's on (the host's open says; bridge.ts steer) */
  private steers = false
  get queued() {
    return this.outbox.items
  }
  get held() {
    return this.outbox.held
  }
  sendNow(id: string) {
    // into the running turn, nothing stopped, when the agent takes it so
    if (this.busy && this.steers && !this.stopped) {
      const q = this.outbox.items.find((x) => x.id === id)
      if (!q) return
      this.outbox.take(id)
      this.changed()
      return void this.steer(q.text, q.message).then((ok) => {
        if (!ok) void this.prompt(q.text, q.message)
      })
    }
    if (!this.outbox.first(id)) return
    this.changed()
    // the turn's end (its "turn" event) sends it; with none running it goes now
    if (this.busy) return this.stopTurn()
    this.sendQueued()
  }
  unqueue(id: string) {
    const t = this.outbox.take(id)
    this.changed()
    return t
  }
  private sendQueued() {
    const q = this.outbox.next()
    if (q && !this.busy) queueMicrotask(() => void this.prompt(q.text, q.message))
  }
  private posted = new PostedThisTurn()
  readonly live = true
  state: AcpSession["state"] = { kind: "opening" }
  asks: Ask[] = []
  private subs = new Set<() => void>()
  private opened?: Promise<void>
  private es?: EventSource
  private sentContext = false
  /** the plan as the agent last had it (prompt): it goes again only when it has changed */
  private planSent?: string
  private agent: SessionAgent & { launch: Launch }
  private host: FeedToolHost
  private context?: () => Promise<{ uri: string; text: string }>
  constructor(seed: SessionUpdate[], agent: SessionAgent & { launch: Launch }, host: FeedToolHost, context?: () => Promise<{ uri: string; text: string }>) {
    this.updates = [...seed]
    this.agent = agent
    this.host = host
    this.context = context
  }
  subscribe(fn: () => void) {
    this.subs.add(fn)
    return () => void this.subs.delete(fn)
  }
  private changed() {
    this.subs.forEach((f) => f())
    anyChanged()
  }
  push(u: SessionUpdate) {
    this.updates = [...this.updates, u]
    this.changed()
  }
  private earlier?: string
  /** the host took up the agent's own earlier session (host/sessions.ts keptAgentSession): it remembers, no recap */
  private resumed = false
  /** how many of its updates, from the first, were read back from what was kept (keepSession) */
  private kept = 0
  restore(earlier: SessionUpdate[]) {
    // what it ran then ran in a process that's gone: nothing of it runs now (src/agent/running.ts)
    this.updates = [...earlier, ENDED, ...this.updates]
    // what was said before: all that's been read back (and the mark after it), an earlier stretch read later (the chat
    // taken back) with it
    this.kept += earlier.length + 1
    this.earlier = recap(this.updates.slice(0, this.kept))
    this.changed()
  }
  private post(body: Record<string, unknown>) {
    return fetch("/host/acp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: this.agent.id, ...body }) }).then(async (r) => {
      if (!r.ok) throw new Error(await r.text())
      return r.json()
    })
  }
  /** Opens the connection. An agent that needs its own login answers with its link and code (host/acp/login.ts):
   *  the page shows them and asks again until the login is done. */
  private async opening(): Promise<void> {
    for (let dropped = 0; ; ) {
      // a cloud machine's first open fetches the agent, and the machine can drop that long request: ask again
      const r = (await this.post({ op: "open", project: this.agent.project, launch: { workspace: workspaceNameOf(this.agent.project), ...this.agent.launch } }).catch((e: Error) => {
        if (!/disconnected|try again|\b50[234]\b/i.test(e.message) || ++dropped > 3) throw e
        return { retry: true }
      })) as { session?: string; resumed?: boolean; steers?: boolean; login?: { url: string; code?: string; expires?: number }; retry?: boolean }
      if (r.retry) {
        await new Promise((ok) => setTimeout(ok, 2000))
        continue
      }
      if (!r.login) return void ((this.resumed = !!r.resumed), (this.steers = !!r.steers))
      if (this.state.kind !== "login" || this.state.url !== r.login.url) ((this.state = { kind: "login", ...r.login }), this.changed())
      await new Promise((ok) => setTimeout(ok, 3000))
    }
  }
  private open() {
    // opened again after it stopped (its agent exited, the host closed the stream): it says so while it opens
    if (!this.opened && this.state.kind === "closed") {
      this.state = { kind: "opening" }
      this.changed()
    }
    this.opened ??= this.opening().then(
      () =>
        new Promise<void>((ok) => {
          const es = new EventSource(hostUrl(`/host/acp/events?agent=${encodeURIComponent(this.agent.id)}`), { withCredentials: WEB })
          this.es = es
          // each (re)connection replays the events from the start
          es.onopen = () => (this.seen = 0)
          es.onmessage = (m) => this.on(JSON.parse(m.data), ok)
          es.onerror = () => {
            if (es.readyState !== EventSource.CLOSED || this.es !== es) return
            this.stop("the feed's host closed the connection")
            this.lost()
          }
        }),
      (e: Error) => {
        this.opened = undefined
        this.stop(e.message)
        throw e
      },
    )
    return this.opened
  }
  private stop(error: string) {
    this.state = { kind: "closed", error }
    this.busy = false
    this.changed()
  }
  /** The connection is gone (its agent exited, or the host's stream closed): its stream is let go, and the next prompt
   *  opens a new one, which starts the agent again and takes up its session (host/acp/hub.ts open), so the chat goes on
   *  where it was rather than answering "ACP connection closed" until raea restarts (raea 0.1.4 review B5). A new
   *  connection that can't take the session up is a new agent session: it's told what was said, as after a reload. */
  /** done once the running turn ends: the connection let go after a move or a stop */
  private afterTurn?: () => void
  moveTo(project: string) {
    if (project === this.agent.project) return
    this.agent = { ...this.agent, project }
    // the connection open works in the old project's folder: it's let go, now or once the turn it's on ends, and the
    // next message opens one in the new folder, which takes up the agent's session there (host/acp/hub.ts open; one
    // that can't is told what was said, as after a reload)
    if (!this.opened) return
    if (this.busy) this.afterTurn = () => this.shut()
    else this.shut()
  }
  halt() {
    if (!this.opened) return
    if (!this.busy) return this.shut()
    this.afterTurn = () => this.shut()
    this.cancel()
    // an agent that doesn't end its turn when asked is let go all the same
    setTimeout(() => {
      if (!this.afterTurn) return
      this.afterTurn = undefined
      this.shut()
    }, 5000)
  }
  /** The agent's process let go on purpose (moveTo, halt): the host ends it (op close), and with it what it left
   *  running; the next message starts it again. */
  private shut() {
    if (!this.opened) return
    void this.post({ op: "close" }).catch(() => {})
    // what it left running ends with it; the host's exit never reaches this page, whose stream goes now (lost)
    this.updates = [...this.updates, ENDED]
    this.lost()
    if (this.busy) {
      this.busy = false
      this.stopped = true
    }
    this.changed()
  }
  private lost() {
    this.es?.close()
    this.es = undefined
    this.opened = undefined
    // the new connection's events start from its own beginning: none of them is one already folded
    this.seen = this.handled = 0
    // what the stopped agent asked can't be answered any more
    this.asks = []
    this.sentContext = false
    this.planSent = undefined
    this.earlier = recap(this.updates, "after its agent stopped")
  }
  private seen = 0
  private handled = 0
  private on(e: { kind: string } & Record<string, never>, ready: () => void) {
    // events replay from the start when the stream reconnects; the ones already folded are skipped
    if (++this.seen <= this.handled) return
    this.handled = this.seen
    switch (e.kind) {
      case "ready":
        this.state = { kind: "open", agent: (e.agent as { name?: string } | undefined)?.name }
        this.updates = [...this.updates, { sessionUpdate: "raea_process", state: "started" }]
        ready()
        break
      case "update":
        // a prompt's own text is folded when sent; an agent's echo of it would show it twice
        if ((e.update as SessionUpdate).sessionUpdate !== "user_message_chunk") this.updates = [...this.updates, e.update]
        break
      case "turn":
        this.busy = !!e.busy
        if (!this.busy) {
          const p = this.posted.end()
          if (p) this.updates = [...this.updates, p]
        }
        // a move or a stop that waited for the turn to end (moveTo, halt), before what's queued goes: after a move it
        // goes to the agent in its new project
        if (!this.busy && this.afterTurn) {
          const f = this.afterTurn
          this.afterTurn = undefined
          f()
        }
        if (!this.busy) this.sendQueued()
        if (e.error) this.updates = [...this.updates, turnFailed(String(e.error))]
        // the agent's own login ran out (Claude's OAuth, #111): the host runs it again on the next open, and this
        // page opens again now, so it shows the link and code the way a first login does
        if (e.login) {
          this.updates = [...this.updates, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `\n\n${this.agent.name} needs to sign in again.` } }]
          this.es?.close()
          this.opened = undefined
          // a new connection's events start from its own beginning: none of them is one already folded
          this.seen = this.handled = 0
          this.state = { kind: "opening" }
          this.changed()
          void this.open().catch(() => {})
        }
        break
      case "permission": {
        const call = e.toolCall as { title?: string; toolCallId: string }
        this.asks = [...this.asks, { id: e.id, title: call.title ?? call.toolCallId, options: e.options }]
        break
      }
      case "permission_done":
        this.asks = this.asks.filter((a) => a.id !== e.id)
        break
      case "tool":
        void this.tool(e.id, e.name as FeedTool, e.input)
        break
      case "auth":
        this.updates = [...this.updates, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `${this.agent.name} needs its own login (${(e.methods as { name: string }[]).map((m) => m.name).join(", ")}). Log in with the agent itself; the feed never holds its credentials.` } }]
        break
      case "notice":
        this.updates = [...this.updates, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `(${String(e.text)})\n\n` } }]
        break
      case "exit": {
        const why = `the agent exited (${e.code})${e.stderr ? `: ${String(e.stderr).trim().split("\n").pop()}` : ""}`
        // what it left running went with it
        this.updates = [...this.updates, ENDED]
        // a turn it was on ends with it, failed, so the message it was answering offers Send again (its own failed turn
        // event, when it comes after this, is on the stream let go below)
        if (this.busy) {
          const p = this.posted.end()
          this.updates = [...this.updates, ...(p ? [p] : []), turnFailed(why)]
        }
        this.stop(why)
        this.lost()
        // what was sent while that turn ran goes to the agent started again, in order
        this.sendQueued()
        return this.changed()
      }
    }
    this.changed()
  }
  private async tool(id: string, name: FeedTool, input: Record<string, unknown>) {
    const h = this.host
    const run: Record<FeedTool, (() => unknown) | undefined> = {
      feed_post: h.feedPost && (() => h.feedPost!(input as unknown as Posted)),
      feed_propose: h.feedPropose && (() => h.feedPropose!(input as { type: string; title: string })),
      item_tags: h.itemTags && (() => h.itemTags!(input as { item: string; tags: string[] })),
      comment_task: h.commentTask && (() => h.commentTask!(input as unknown as CommentTaskInput)),
      feed_brief: h.brief && (() => h.brief!()),
      feed_items: h.items && (() => h.items!()),
      plan_read: h.plan && (() => h.plan!("plan_read", input)),
      plan_add: h.plan && (() => h.plan!("plan_add", input)),
      plan_update: h.plan && (() => h.plan!("plan_update", input)),
      plan_close: h.plan && (() => h.plan!("plan_close", input)),
      editor_selection: () => editorSelection(),
      editor_edit: () => editorEdit(input as EditorEdit),
      whiteboard_read: h.whiteboardRead && (() => h.whiteboardRead!(input as { board: string })),
      whiteboard_write: h.whiteboardWrite && (() => h.whiteboardWrite!(input as WhiteboardWrite)),
      flow_board: h.flowBoard && (() => h.flowBoard!(input as { workflow: string; title: string })),
      flow_write: h.flowWrite && (() => h.flowWrite!(input as unknown as { board: string } & Changes)),
      flow_run: h.flowRun && (() => h.flowRun!(input as { board: string })),
      workspace_read: h.workspaceRead && (() => h.workspaceRead!()),
      channel_create: h.channelCreate && (() => h.channelCreate!(String(input.about))),
      share_link: h.share && (() => h.share!("share_link", input)),
      share_links: h.share && (() => h.share!("share_links", input)),
      share_change: h.share && (() => h.share!("share_change", input)),
      project_collaborators: h.share && (() => h.share!("project_collaborators", input)),
      // the host answers these itself (host/storage/agent.ts): they never reach a page
      storage_status: undefined,
      bug_report: undefined,
      storage_plan: undefined,
      storage_trash: undefined,
      footage_add: undefined,
      // and these (host/rules-tools.ts)
      rules_read: undefined,
      rule_add: undefined,
    }
    let out: unknown
    try {
      const f = run[name]
      if (!f) throw new Error(`${name} isn't offered here`)
      // a whiteboard's tools lay the board out and save it, so they answer when that's done
      out = await f()
    } catch (e) {
      return void this.post({ op: "tool", id, error: (e as Error).message })
    }
    if (name === "feed_post" || name === "feed_propose") this.posted.add(out)
    void this.post({ op: "tool", id, output: out })
  }
  // what the person sent while a turn was running (a note from an item, a second message): Outbox
  get waiting() {
    return this.outbox.waiting
  }
  async prompt(text: string, message?: string): Promise<void> {
    // a chat that is a session still open in its terminal: the words go to that session, never to a copy of it (chat/tell.ts)
    const out = followedOf(this.agent.id)
    if (out) return void this.tell(out, text, message)
    if (this.busy) {
      // into the turn it's on, when the agent takes one so (Claude's adapter: between its tool calls, a command running
      // in the foreground left running in the background, Shane 11-16: "if the agent is runnign something we can
      // background the process to give the note just dont kill its temrinal"); otherwise, or while a Stop holds what
      // waited, it waits for the turn's end
      if (this.steers && !this.stopped && !this.outbox.held && !this.outbox.items.length && (await this.steer(text, message))) return
      // the turn ended while it was being steered: it goes as a turn of its own
      if (!this.busy) return this.prompt(text, message)
      return void (this.outbox.add(text, message), this.changed())
    }
    // held after a Stop: what waited goes first, in order, and this after it
    if (this.outbox.items.length) {
      this.outbox.add(text, message)
      this.outbox.held = false
      return this.sendQueued()
    }
    // busy before the prompt shows, so nothing reads its turn as already over; sending until the host has it
    this.busy = true
    this.stopped = false
    this.sending = true
    this.push({ sessionUpdate: "user_message_chunk", content: userText(text, message) })
    try {
      await this.open()
      const blocks: ContentBlock[] = []
      // a slash command (a skill, /compact) goes alone: an agent runs one only when it is the whole prompt (Claude's
      // adapter read "/context" after raea's context, or before it, as words to answer, 11-16); the instructions,
      // context and plan go with the next message instead
      if (!agentCommand(text, commandsIn(this.updates) ?? rememberedCommands(this.agent.launch.registry ?? this.agent.id))) {
        // the agent's standing instructions (the agent editor), ahead of the project's context, with its first message
        const said = !this.sentContext && this.agent.instructions?.()?.trim()
        if (said) blocks.push({ type: "resource", resource: { uri: `raea://agent/${this.agent.id}/instructions`, text: said, mimeType: "text/markdown" } })
        if (!this.sentContext && this.context) {
          const c = await this.context().catch(() => undefined)
          if (c) blocks.push({ type: "resource", resource: { uri: c.uri, text: c.text, mimeType: "text/markdown" } })
        }
        // a session opened again on a new agent session (one the agent couldn't take up): it's told what was said and done
        if (!this.sentContext && this.earlier && !this.resumed) blocks.push({ type: "resource", resource: { uri: `raea://session/${this.agent.id}/earlier`, text: this.earlier, mimeType: "text/markdown" } })
        this.sentContext = true
        // the project's plan as it is now: its open tasks by id and the rule to keep it (raea docs/plan.feature PL5),
        // when it has changed since the agent last had it. Sent with every message, the same plan was said over and over
        // (Shane 11-16: "why we append and sometimes duplciate notes to the agent ... anything batched or sent
        // automatically for the user is also consolidated for agent consulmption")
        const plan = await Promise.resolve(this.agent.plan?.()).catch(() => undefined)
        if (plan && plan !== this.planSent) {
          blocks.push({ type: "resource", resource: { uri: `raea://plan/${this.agent.project}`, text: plan, mimeType: "text/markdown" } })
          this.planSent = plan
        }
      } else {
        // a command (/compact) can take what the agent had: the plan goes with the next message again
        this.planSent = undefined
      }
      blocks.push({ type: "text", text })
      await this.post({ op: "prompt", prompt: blocks })
      this.sending = false
      this.changed()
    } catch {
      this.sending = false
      this.busy = false
      this.changed()
    }
  }
  /** Words into the running turn (the host's steer op): in the thread at once, as said; false when the agent didn't
   *  take them (no turn by then, or it can't), for the caller to queue or send. */
  private async steer(text: string, message?: string): Promise<boolean> {
    // in the thread before it goes, so the agent's answer to it, which can come before the host's reply, follows it
    const said: SessionUpdate = { sessionUpdate: "user_message_chunk", content: userText(text, message, true) }
    this.push(said)
    const r = (await this.post({ op: "steer", prompt: [{ type: "text", text }] }).catch(() => ({}))) as { outcome?: string }
    if (r.outcome === "injected") return true
    this.updates = this.updates.filter((u) => u !== said)
    this.changed()
    return false
  }
  /** The person's words to the open terminal session this chat follows; if its terminal has closed meanwhile, the
   *  chat takes the session up as itself and sends them as its next turn. */
  private async tell(out: Tellable, text: string, message?: string) {
    const words = ownWords(text)
    if (!(await tellOutside(this.agent.id, out, words, message, this.agent.project))) return void this.prompt(text, message)
    this.push({ sessionUpdate: "user_message_chunk", content: userText(words, message) })
    this.changed()
  }
  cancel() {
    // the person's Stop: what waited for this turn waits for a Send
    if (this.busy && this.outbox.items.length) this.outbox.held = true
    this.stopTurn()
  }
  private stopTurn() {
    // the turn ends when the agent says so (its "turn" event): until then it reads as stopping
    if (this.busy && !this.stopped) {
      this.stopped = true
      this.changed()
    }
    if (this.opened) void this.post({ op: "cancel" })
  }
  answer(id: string, option?: string) {
    void this.post({ op: "permission", id, option })
  }
}

const sessions = new Map<string, AcpSession>()
// updates for a session (an agent in a channel, keyed by its connection) that hasn't been opened yet; it opens with them after its recorded turns
const pending = new Map<string, SessionUpdate[]>()

/** Relays updates into an agent's session in a channel (its connection), opened or not. */
export function deliver(connection: string, ...updates: SessionUpdate[]) {
  const s = sessions.get(connection)
  if (s) updates.forEach((u) => s.push(u))
  else pending.set(connection, [...(pending.get(connection) ?? []), ...updates])
}

const watchers = new Set<() => void>()
const anyChanged = () => watchers.forEach((f) => f())
/** Calls back when any session changes (an ask arrives or is answered), for what shows asks outside the agent's view. */
export function watchSessions(fn: () => void): () => void {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}
const names = new Map<string, string>()
/** Every permission a live session is waiting on, with the agent's name: the person answers wherever they are. */
export function waitingAsks(): { connection: string; name: string; session: AcpSession; ask: Ask }[] {
  return [...sessions].flatMap(([connection, session]) => (session.live ? session.asks.map((ask) => ({ connection, name: names.get(connection) ?? "Your AI", session, ask })) : []))
}

/** Hands a real agent's session (an outside AI over ACP, keyed by its connection) its next turn, as if the person had
 *  typed it there. False when no live session is open for that connection. */
export function promptSession(connection: string, text: string, message?: string): boolean {
  const s = sessions.get(connection)
  if (!s?.live) return false
  s.prompt(text, message)
  return true
}

/** A session opened in this page, by connection: none until something has opened it (the agent's view, a prompt). */
export const sessionOf = (connection: string): AcpSession | undefined => sessions.get(connection)

/** A session's state for Settings, read only: none until the agent's view has opened it. */
export const sessionState = (connection: string): AcpSession["state"] | undefined => sessions.get(connection)?.state

const turns = new Set<(connection: string, busy: boolean, asked: string) => void>()
/** Told when a session's turn starts (busy) and ends, by connection, with the message it's answering: the store shows
 *  that as the agent's working state, so a mark turns only while a turn is really running. */
export function onTurn(fn: (connection: string, busy: boolean, asked: string) => void): () => void {
  turns.add(fn)
  return () => void turns.delete(fn)
}

/** One session per agent for the life of the page, so leaving the view and coming back keeps the conversation. */
/** Who a session is: its connection's id, the agent's name, its project, how it's launched, its standing instructions
 *  and, each turn, the project's plan as the agent should see it (given the feed message the turn answers). */
export interface SessionAgent {
  id: string
  name: string
  project: string
  launch?: Launch
  instructions?: () => string | undefined
  plan?: () => Promise<string | undefined> | string | undefined
}

export function sessionFor(agent: SessionAgent, seed: SessionUpdate[], host: FeedToolHost, context?: () => Promise<{ uri: string; text: string }>): AcpSession {
  let s = sessions.get(agent.id)
  if (!s) {
    const from = [...seed, ...(pending.get(agent.id) ?? [])]
    s = agent.launch ? new BridgedSession(from, { ...agent, launch: agent.launch }, host, context) : new ScriptedSession(from, agent, host, context)
    pending.delete(agent.id)
    sessions.set(agent.id, s)
    names.set(agent.id, agent.name)
    keepSession(agent.id, s)
    // whatever reads every session (the feed's messages, src/feed/messages.ts) hears this one: a live one says so
    // itself, a scripted one through its subscribers; and that it opened, after the render that opened it
    if (!s.live) s.subscribe(anyChanged)
    queueMicrotask(anyChanged)
    // a turn starting or ending is what makes the agent "working" in the sidebar and on its marks (onTurn)
    const it = s
    let was = false
    it.subscribe(() => {
      if (it.busy === was) return
      was = it.busy
      const asked = [...it.updates].reverse().find((u) => u.sessionUpdate === "user_message_chunk")
      const text = asked && "content" in asked && asked.content.type === "text" ? asked.content.text : ""
      turns.forEach((f) => f(agent.id, it.busy, text))
    })
  }
  return s
}

/** What comes before it ran in an agent process that's gone (protocol.ts raea_process). */
const ENDED: SessionUpdate = { sessionUpdate: "raea_process", state: "ended" }

/** The text of an update the person or agent wrote, for a recap. */
const said = (u: SessionUpdate): string => ("content" in u && u.content && typeof u.content === "object" && "type" in u.content && u.content.type === "text" ? String(u.content.text) : "")

/** What a session said and did before, as a live agent reads it when the session opens again: the person's words, its
 *  replies and the tools it called, newest last, at most about 12,000 characters. */
export function recap(updates: SessionUpdate[], why = "after the app was closed or reloaded"): string {
  const lines: string[] = []
  let last = ""
  for (const u of updates) {
    const who = u.sessionUpdate === "user_message_chunk" ? "Person" : u.sessionUpdate === "agent_message_chunk" ? "You" : u.sessionUpdate === "tool_call" ? "Tool" : ""
    if (!who) continue
    const text = who === "Tool" ? String((u as { title?: unknown }).title ?? "") : said(u)
    if (!text.trim()) continue
    // a reply streams in chunks: one speaker's run is one line
    if (who === last && who !== "Tool") lines[lines.length - 1] += text
    else lines.push(`${who}: ${text}`)
    last = who
  }
  let out = lines.join("\n")
  if (out.length > 12_000) out = `…${out.slice(-12_000)}`
  return `This session is open again in raea ${why}. What was said and done in it before, oldest first:\n\n${out}\n\nCarry on from there.`
}

/** How far back a chat's kept history has been read (keepSession): whether there's more before it, and whether a read
 *  of it is on its way. */
export interface History {
  more: boolean
  loading: boolean
}
const histories = new Map<string, History & { earlier: (until?: string) => Promise<void> }>()
const historyWatchers = new Set<() => void>()
/** A chat's history as read so far; undefined until its first read is back. */
export const historyOf = (conn: string): History | undefined => histories.get(conn)
export function watchHistory(fn: () => void): () => void {
  historyWatchers.add(fn)
  return () => void historyWatchers.delete(fn)
}
/** Reads the stretch of a chat's kept history before what it has; with `until` (a feed message's id), back as far as
 *  the turn that message went out in. Nothing when there's no more, or the read already on its way. */
export const loadEarlier = (conn: string, until?: string): Promise<void> => histories.get(conn)?.earlier(until) ?? Promise.resolve()

/** Keeps what the session says and does on this computer (host/sessions.ts) and puts back what it said before: every new
 *  update is appended a moment after it lands, with when (keptAt); the project's context it was handed isn't (it's sent
 *  again). What's read back is the latest stretch of it; the stretches before come as the chat is taken back to them
 *  (loadEarlier). Once kept, what a tool gave is let go of in the page, past what the chat shows (lighten.ts). */
function keepSession(conn: string, s: AcpSession) {
  const saved = new WeakSet<SessionUpdate>(s.updates)
  let queued = false
  // nothing is saved until what was kept is read back: a save landing first would come back in the read, twice
  let read = false
  const save = () => {
    queued = false
    if (!read) return
    const fresh = s.updates.filter((u) => !saved.has(u))
    fresh.forEach((u) => saved.add(u))
    // the project's context is sent again each time, and a process's start or end means nothing after a reload
    const keep = fresh.filter((u) => !(u.sessionUpdate === "user_message_chunk" && "content" in u && u.content?.type === "resource") && u.sessionUpdate !== "raea_process")
    const now = Date.now()
    for (const u of keep) (u as { keptAt?: number }).keptAt ??= now
    if (keep.length) void fetch("/host/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "append", conn, updates: keep }) }).catch(() => {})
    // the file has it all now (the body above is already written)
    keep.forEach(lighten)
  }
  let pending: Promise<void> | undefined
  const history = (h: History) => {
    histories.set(conn, { ...h, earlier })
    historyWatchers.forEach((f) => f())
  }
  const kept = (more: Record<string, unknown> = {}) =>
    fetch("/host/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "read", conn, ...more }) }).then((r) =>
      r.ok ? (r.json() as Promise<{ updates?: SessionUpdate[]; before?: number; more?: boolean }>) : { updates: [] as SessionUpdate[] },
    )
  // where the next read back starts (a byte in the kept file)
  let before = 0
  const took = (got: { updates?: SessionUpdate[]; before?: number; more?: boolean }) => {
    const updates = got.updates ?? []
    updates.forEach((u) => saved.add(u))
    if (updates.length) s.restore(updates)
    before = got.before ?? 0
    history({ more: !!got.more && before > 0, loading: false })
  }
  function earlier(until?: string): Promise<void> {
    const h = histories.get(conn)
    if (pending || !h?.more) return pending ?? Promise.resolve()
    history({ ...h, loading: true })
    const p = kept({ before, ...(until ? { until } : {}) })
      .then(took, () => history({ ...h, loading: false }))
      .finally(() => (pending = undefined))
    pending = p
    return p
  }
  s.subscribe(() => {
    if (queued) return
    queued = true
    setTimeout(save, 250)
  })
  void kept()
    .then(took)
    .catch(() => {})
    .finally(() => {
      read = true
      save()
    })
}

/** The project's context as `raea context` prints it, for the brief as it stands now (void's host runs the command:
 *  POST /host/context). */
export async function projectContext(project: string, brief: string): Promise<{ uri: string; text: string }> {
  const res = await fetch("/host/context", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project, brief }) })
  if (!res.ok) throw new Error(await res.text())
  return { uri: `raea://context/${project}`, text: await res.text() }
}
