import { type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { appendFileSync, mkdirSync } from "node:fs"
import { createServer, type Server } from "node:http"
import path from "node:path"
import { Readable, Writable } from "node:stream"
import { start, stop } from "./command.ts"
import { type Command, terminalCommand } from "./login.ts"
import { mcpServer, type McpMember } from "./members.ts"
import { authState, errorText, INIT, modelsOf } from "./probe.ts"
import * as acp from "@agentclientprotocol/sdk"
import type { Spawn } from "./registry.ts"
import { keyMethodIn } from "../keys.ts"

// The ACP bridge: the feed as an ACP client (agentclientprotocol.com, protocol v1). It starts the agent a project
// connects as a subprocess, speaks JSON-RPC to it over stdio, and turns what the agent sends into events for the page:
// session/update as it comes, a permission the agent asks for, a call to one of the feed's tools. The feed's tools reach
// the agent as an MCP server named in session/new (feed-mcp.ts, a stdio server any agent can start), which calls back
// into this bridge over a local HTTP endpoint only it knows the key to. Auth is the agent's own: the bridge never reads
// or writes an agent's credentials, and an agent that needs a login says so in its authMethods.

export type BridgeEvent =
  | { kind: "ready"; agent?: { name: string; version?: string }; session: string; caps: acp.AgentCapabilities; /** the agent's kept session was taken up again (BridgeOptions.resume): it remembers what was said */ resumed?: boolean }
  | { kind: "update"; update: acp.SessionUpdate }
  | { kind: "permission"; id: string; toolCall: acp.RequestPermissionRequest["toolCall"]; options: acp.PermissionOption[] }
  | { kind: "permission_done"; id: string; option?: string }
  | { kind: "tool"; id: string; name: string; input: Record<string, unknown> }
  | { kind: "tool_done"; id: string }
  | { kind: "turn"; busy: boolean; stopReason?: string; error?: string; login?: boolean }
  | { kind: "auth"; methods: acp.AuthMethod[]; error: string }
  | { kind: "exit"; code: number | null; stderr: string }
  /** something the page should say that isn't the agent's: a configured MCP server that couldn't be run */
  | { kind: "notice"; text: string }

export interface BridgeOptions {
  spawn: Spawn
  /** where the agent works */
  cwd: string
  /** what the feed's tools do: the page answers them, since the feed's state lives there */
  tools: (name: string, input: Record<string, unknown>) => Promise<unknown>
  /** answers a permission before the page sees it (RAEA_ACP_ALLOW), or leaves it to the page */
  permit?: (options: acp.PermissionOption[], toolCall?: acp.RequestPermissionRequest["toolCall"]) => string | undefined
  /** a JSONL file each JSON-RPC message and tool call is appended to, for replay tests (feed-replay.ts) */
  record?: string
  /** the feed-mcp.ts to name in session/new; tests point it elsewhere */
  mcp?: string
  /** the MCP servers the workspace's configuration names (host/acp/members.ts), given to it beside the feed's */
  members?: McpMember[]
  /** the feed tools this agent may call (Launch.tools): the feed's MCP server lists only these. None set is all */
  allow?: string[]
  /** the agent's session to take up again (a session id it gave before, kept by the hub in host/sessions.ts): resumed
   *  when the agent offers session/resume, else loaded (session/load, its replay of the history dropped: the page has
   *  the history already), else a new session is opened as when there's none */
  resume?: string
  /** `resume` is a session another program still has open (a terminal's Claude Code, outside-chat.ts): forked, when
   *  the agent offers session/fork, so this one carries on from it and the other goes on by itself */
  fork?: boolean
  /** the model to run on (a value of the agent's model option, as its probe listed it: host/acp/probe.ts Models), set
   *  with session/set_config_option once the session is open; one it refuses is said, and the session runs on its own */
  model?: string
  /** the AI's other session options, by option id (src/model/types.ts AgentOption), set after the model the same way;
   *  one it doesn't have, or a value it doesn't offer, is said and left */
  options?: Record<string, string | boolean>
}

/** A line of a recording: a message the client sent ("out") or got ("in"), or a feed tool call and what it answered. */
export type Recorded = { dir: "out" | "in"; msg: unknown } | { dir: "tool"; name: string; input: unknown; output: unknown }

export class Bridge {
  readonly events: BridgeEvent[] = []
  session = ""
  private subs = new Set<(e: BridgeEvent) => void>()
  private child: ChildProcess
  private conn: acp.ClientSideConnection
  private tools: Server
  private key = randomBytes(16).toString("hex")
  private asks = new Map<string, (option?: string) => void>()
  private seq = 0
  private stderr = ""
  private caps: acp.AgentCapabilities = {}
  /** the agent takes a message into the turn it's on (ACP steering: InitializeResponse._meta.steering.supported) */
  steering = false
  private authMethods: acp.AuthMethod[] = []
  /** the agent's login ran out mid-session (a turn failed to authenticate, #111): the login a terminal runs, for the
   *  next open to run before a new connection (hub.ts open) */
  needsLogin?: Command
  /** the config options a kept session came back with (session/resume or session/load) */
  private keptOptions: acp.SessionConfigOption[] | null | undefined
  private exited = false
  /** the agent's process ended, or never started: what start() races the agent's answers against */
  private gone: Promise<never>
  /** a kept session is being loaded: the updates it replays are history the page has, not news */
  private loading = false
  /** the session opened is the kept one (BridgeOptions.resume) */
  resumed = false
  private o: BridgeOptions

  private constructor(o: BridgeOptions) {
    this.o = o
    mkdirSync(o.cwd, { recursive: true })
    this.child = start(o.spawn.command, o.spawn.args, { cwd: o.cwd, env: { ...process.env, ...o.spawn.env }, stdio: ["pipe", "pipe", "pipe"] })
    this.child.stderr!.on("data", (d) => (this.stderr = (this.stderr + d).slice(-8000)))
    this.gone = new Promise<never>((_, no) => {
      this.child.once("exit", (code) => no(new Error(`the agent exited (${code}) before its session opened: ${this.stderr.trim().slice(-600)}`)))
      // a command that never started (ENOENT, EINVAL, EACCES) has no "exit" after it: unheard, the session waited for
      // it with nothing said (0.1.7 on Windows, where `npx` was ENOENT: "can't connect", and 0 errors in the report)
      this.child.once("error", (e) => no(new Error(`raea couldn't start ${path.basename(o.spawn.command)}: ${e.message}`)))
    })
    this.gone.catch(() => {})
    this.child.on("exit", (code) => {
      if (this.exited) return
      this.exited = true
      this.emit({ kind: "exit", code, stderr: this.stderr })
      this.tools.close()
    })
    this.child.on("error", (e) => {
      if (this.exited) return
      this.exited = true
      this.stderr = `${this.stderr}${this.stderr ? "\n" : ""}raea couldn't start ${o.spawn.command}: ${e.message}`.slice(-8000)
      this.emit({ kind: "exit", code: null, stderr: this.stderr })
    })
    let stream = tapped(acp.ndJsonStream(Writable.toWeb(this.child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(this.child.stdout!) as ReadableStream<Uint8Array>), (m) => this.wire(m))
    if (o.record) stream = recorded(stream, (r) => appendFileSync(o.record!, JSON.stringify(r) + "\n"))
    this.conn = new acp.ClientSideConnection(() => this.client(), stream)
    this.tools = createServer((req, res) => {
      if (req.headers["x-feed-key"] !== this.key) return void ((res.statusCode = 403), res.end())
      let s = ""
      req.on("data", (c) => (s += c))
      req.on("end", async () => {
        // a body that isn't a tool call is the asker's mistake: answered 400, never thrown here, where nothing would
        // catch it and the feed's host would go down with it (raea 0.1.4 review)
        let call: { name: string; input: Record<string, unknown> }
        try {
          call = JSON.parse(s) as typeof call
          if (typeof call?.name !== "string") throw new Error("it names no tool")
        } catch (e) {
          res.statusCode = 400
          return void res.end(JSON.stringify({ error: `not a tool call: ${(e as Error).message}` }))
        }
        const { name, input = {} } = call
        try {
          const output = await o.tools(name, input)
          if (o.record) appendFileSync(o.record, JSON.stringify({ dir: "tool", name, input, output } satisfies Recorded) + "\n")
          res.setHeader("content-type", "application/json")
          res.end(JSON.stringify({ output }))
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: (e as Error).message }))
        }
      })
    })
  }

  /** Starts the agent, initializes ACP v1 and opens a session in `cwd` with the feed's tools. */
  static async open(o: BridgeOptions): Promise<Bridge> {
    const b = new Bridge(o)
    await new Promise<void>((ok) => b.tools.listen(0, "127.0.0.1", ok))
    try {
      await b.start()
    } catch (e) {
      b.close()
      throw e
    }
    return b
  }

  private async start() {
    const exit = this.gone
    const init = await Promise.race([this.conn.initialize(INIT), exit])
    this.caps = init.agentCapabilities ?? {}
    this.steering = !!(init._meta as { steering?: { supported?: boolean } } | null | undefined)?.steering?.supported
    this.authMethods = init.authMethods ?? []
    // signed out by the agent's own word (Claude's adapter opens a session anyway, and only the first turn fails): its
    // login runs first, as when a session refuses to open
    if (this.authMethods.length && (await Promise.race([authState(this.conn, init), exit])) === "unauthenticated") {
      const term = this.authMethods.map((m) => terminalCommand(m, this.o.spawn)).find(Boolean)
      if (term) throw Object.assign(new Error(`${init.agentInfo?.name ?? "the agent"} needs its login`), { login: term })
    }
    const port = (this.tools.address() as { port: number }).port
    const mcpServers: acp.McpServer[] = [
      {
        name: "feed",
        command: process.execPath,
        args: [this.o.mcp ?? process.env.RAEA_FEED_MCP ?? path.join(import.meta.dirname, "feed-mcp.ts")],
        env: [
          { name: "RAEA_FEED_TOOLS", value: `http://127.0.0.1:${port}/` },
          { name: "RAEA_FEED_KEY", value: this.key },
          ...(this.o.allow ? [{ name: "RAEA_FEED_ALLOW", value: this.o.allow.join(",") }] : []),
        ],
      },
      // a member that can't be run is left out and said, rather than stopping the agent
      ...(await Promise.all((this.o.members ?? []).map((m) => mcpServer(m, this.caps).catch((e: Error) => (this.emit({ kind: "notice", text: e.message }), undefined))))).filter((m): m is acp.McpServer => !!m),
    ]
    // the kept session first; a new one only when it can't be taken up (or there's none)
    const kept = this.o.resume ? await this.takeUp(this.o.resume, mcpServers, exit) : undefined
    const open = async (): Promise<{ sessionId: string; configOptions?: acp.SessionConfigOption[] | null }> => (kept ? { sessionId: kept, configOptions: this.keptOptions } : this.conn.newSession({ cwd: this.o.cwd, mcpServers }))
    let s: { sessionId: string; configOptions?: acp.SessionConfigOption[] | null }
    try {
      s = await Promise.race([open(), exit])
    } catch (e) {
      // auth_required: the agent's own login is missing. With one way to log in, ask the agent to run it; otherwise
      // the page shows the ways and the person logs in with the agent itself.
      const methods = init.authMethods ?? []
      if ((e as { code?: number }).code !== -32000 || !methods.length) throw e
      // a key pasted in Your AI is in its environment already: sign in with it (Google Antigravity waits to be told to)
      const keyed = keyMethodIn(methods, this.o.spawn.env)
      if (!keyed) {
        // a login only a terminal can run: the hub runs it and the page shows its code (login.ts); open again after
        const term = methods.map((m) => terminalCommand(m, this.o.spawn)).find(Boolean)
        if (term) throw Object.assign(new Error(`${init.agentInfo?.name ?? "the agent"} needs its login`), { login: term })
        this.emit({ kind: "auth", methods, error: (e as Error).message })
        if (methods.length > 1) throw e
      }
      await this.conn.authenticate({ methodId: (keyed ?? methods[0]).id })
      s = await Promise.race([open(), exit])
    }
    this.session = s.sessionId
    let now = s.configOptions
    if (this.o.model) now = (await this.useModel(this.o.model, now)) ?? now
    if (this.o.options && Object.keys(this.o.options).length) await this.useOptions(this.o.options, now)
    this.emit({ kind: "ready", agent: init.agentInfo ? { name: init.agentInfo.name, version: init.agentInfo.version } : undefined, session: this.session, caps: this.caps, resumed: this.resumed })
  }

  /** Puts the session on `model` (its model option's value), unless it's on it already; a refusal is said. The options
   *  as they are after (a model can change what else is offered), when it switched. */
  private async useModel(model: string, options: acp.SessionConfigOption[] | null | undefined): Promise<acp.SessionConfigOption[] | null | undefined> {
    const m = modelsOf(options)
    if (m?.current === model) return
    if (m && !m.options.some((o) => o.value === model)) return void this.emit({ kind: "notice", text: `${model} isn't one of this agent's models now; it runs on ${m.current}.` })
    try {
      return (await this.conn.setSessionConfigOption({ sessionId: this.session, configId: m?.option ?? "model", value: model }))?.configOptions
    } catch (e) {
      this.emit({ kind: "notice", text: `The agent didn't switch to ${model} (${(e as Error).message}); it runs on its own model.` })
    }
  }

  /** Sets each of the session's other options to the value asked, in turn; one the agent doesn't have, or a value it
   *  doesn't offer, is said and left on the agent's own. */
  private async useOptions(want: Record<string, string | boolean>, options: acp.SessionConfigOption[] | null | undefined) {
    let now = options ?? []
    for (const [id, value] of Object.entries(want)) {
      const o = now.find((x) => x.id === id)
      if (!o) {
        this.emit({ kind: "notice", text: `This agent has no option "${id}" now; it's left as the agent has it.` })
        continue
      }
      if (o.currentValue === value) continue
      if (o.type === "select") {
        const values = (o.options as (acp.SessionConfigSelectOption | acp.SessionConfigSelectGroup)[]).flatMap((x) => ("options" in x ? x.options : [x])).map((x) => x.value)
        if (typeof value !== "string" || !values.includes(value)) {
          this.emit({ kind: "notice", text: `${o.name} can't be ${String(value)} now; it stays ${String(o.currentValue)}.` })
          continue
        }
      } else if (typeof value !== "boolean") continue
      try {
        const r = await this.conn.setSessionConfigOption(
          typeof value === "boolean" ? { sessionId: this.session, configId: id, type: "boolean", value } : { sessionId: this.session, configId: id, value },
        )
        if (r?.configOptions) now = r.configOptions
      } catch (e) {
        this.emit({ kind: "notice", text: `The agent didn't set ${o.name} to ${String(value)} (${(e as Error).message}).` })
      }
    }
  }

  /** Takes up the agent's kept session, if it offers a way to: its id, or undefined (a session it no longer has, or no
   *  way to take one up), and the new session is used. */
  private async takeUp(id: string, mcpServers: acp.McpServer[], exit: Promise<never>): Promise<string | undefined> {
    // one another program still has open (BridgeOptions.fork) is copied, when the agent can: a session of its own
    // that remembers it all, while the other goes on by itself; an agent that can't fork takes it up as below
    const fork = this.o.fork && this.caps.sessionCapabilities?.fork
    const by = fork ? "fork" : this.caps.sessionCapabilities?.resume ? "resume" : this.caps.loadSession ? "load" : undefined
    if (!by) return undefined
    const params = { sessionId: id, cwd: this.o.cwd, mcpServers }
    this.loading = by === "load"
    try {
      const r = await Promise.race([by === "fork" ? this.conn.unstable_forkSession(params) : by === "resume" ? this.conn.resumeSession(params) : this.conn.loadSession(params), exit])
      this.keptOptions = r?.configOptions
      this.resumed = true
      return by === "fork" ? (r as acp.ForkSessionResponse).sessionId : id
    } catch (e) {
      // a missing login (auth_required) fails the new session too, which asks for it; anything else is said
      if ((e as { code?: number }).code !== -32000) this.emit({ kind: "notice", text: `The agent's earlier session couldn't be taken up (${(e as Error).message}); this is a new one, told what was said before.` })
      return undefined
    } finally {
      this.loading = false
    }
  }

  private client(): acp.Client {
    return {
      sessionUpdate: async (n) => {
        if (this.loading) return
        // a subagent's own session (nativeSubagentSessions) is its business: the chat is the agent's, and it hears
        // that a subagent runs and how it ended from the agent's own session (wire, below)
        if (this.session && n.sessionId !== this.session) return
        // taken off the wire already, should a later SDK let them through
        if (AIR.test(n.update.sessionUpdate)) return
        this.emit({ kind: "update", update: n.update })
      },
      requestPermission: async (r) => {
        const auto = this.o.permit?.(r.options, r.toolCall)
        const id = `perm-${++this.seq}`
        if (auto) {
          this.emit({ kind: "permission_done", id, option: auto })
          return { outcome: { outcome: "selected", optionId: auto } }
        }
        this.emit({ kind: "permission", id, toolCall: r.toolCall, options: r.options })
        const option = await new Promise<string | undefined>((ok) => this.asks.set(id, ok))
        this.emit({ kind: "permission_done", id, option })
        return option ? { outcome: { outcome: "selected", optionId: option } } : { outcome: { outcome: "cancelled" } }
      },
    }
  }

  /** What the agent says about its background work and its subagents (the AIR extension INIT declares: async_task_*,
   *  subagent_*), for this session alone. They aren't ACP's own updates and the SDK's schema drops them before
   *  sessionUpdate, so they're read here as they come in; src/agent/running.ts reads them. */
  private wire(m: acp.AnyMessage) {
    const n = m as { method?: string; params?: { sessionId?: string; update?: { sessionUpdate?: unknown } } }
    const u = n.params?.update
    if (n.method !== "session/update" || this.loading || typeof u?.sessionUpdate !== "string" || !AIR.test(u.sessionUpdate)) return
    if (this.session && n.params?.sessionId !== this.session) return
    this.emit({ kind: "update", update: u as unknown as acp.SessionUpdate })
  }

  subscribe(fn: (e: BridgeEvent) => void) {
    this.subs.add(fn)
    return () => void this.subs.delete(fn)
  }
  /** an event from outside the agent, in the same stream (the hub's tool calls to the page) */
  push(e: BridgeEvent) {
    this.emit(e)
  }
  private emit(e: BridgeEvent) {
    this.events.push(e)
    this.subs.forEach((f) => f(e))
  }

  /** Sends a turn. Context the agent can't take embedded (promptCapabilities.embeddedContext) goes as text. */
  async prompt(blocks: acp.ContentBlock[]): Promise<string> {
    const embedded = this.caps.promptCapabilities?.embeddedContext
    const prompt = blocks.map((b): acp.ContentBlock => (b.type === "resource" && !embedded && "text" in b.resource ? { type: "text", text: `<context uri="${b.resource.uri}">\n${b.resource.text}\n</context>` } : b))
    this.emit({ kind: "turn", busy: true })
    try {
      const r = await this.conn.prompt({ sessionId: this.session, prompt })
      this.emit({ kind: "turn", busy: false, stopReason: r.stopReason })
      return r.stopReason
    } catch (e) {
      const err = e as Error & { code?: number; data?: unknown }
      // the agent's own login ran out while its session was open (Claude: "Failed to authenticate: OAuth session
      // expired and could not be refreshed", with Settings still saying signed in, #111): opening fails only at a
      // session's start, so this is the one place it shows. The next open runs the agent's login again (hub.ts open),
      // when it has one a terminal can run; the page learns it from the turn and opens again.
      if (authFailed(err)) this.needsLogin = this.authMethods.map((m) => terminalCommand(m, this.o.spawn)).find(Boolean)
      this.emit({ kind: "turn", busy: false, error: errorText(err), ...(this.needsLogin ? { login: true } : {}) })
      throw e
    }
  }

  /** A message into the turn the agent is on (ACP steering, `_session/steering`), not a turn of its own: Claude's
   *  adapter takes it between tool calls, and a command running in the foreground goes on in the background rather
   *  than being stopped (Shane 11-16: "if the agent is runnign something we can background the process to give the
   *  note just dont kill its temrinal"). Answers how it went: "injected", or "promptRequired" when no turn was running
   *  by the time it arrived (the page then sends it as a prompt). */
  async steer(blocks: acp.ContentBlock[]): Promise<string> {
    const r = (await this.conn.request("_session/steering", { sessionId: this.session, prompt: blocks, _meta: { steering: { idleBehavior: "promptRequired" } } })) as { outcome?: string }
    return r.outcome ?? "unknown"
  }

  /** session/cancel; permissions still open are answered cancelled, as the protocol asks. */
  cancel() {
    this.asks.forEach((ok) => ok(undefined))
    this.asks.clear()
    return this.conn.cancel({ sessionId: this.session })
  }

  /** The page's answer to a permission: an option id, or none to cancel it. */
  answer(id: string, option?: string) {
    this.asks.get(id)?.(option)
    this.asks.delete(id)
  }

  get alive() {
    return !this.exited
  }

  /** Stops the agent; resolves once its process has exited (a caller removing its folder waits for that: Windows). */
  close(): Promise<void> {
    this.tools.close()
    return this.exited ? Promise.resolve() : stop(this.child)
  }
}

/** Whether a turn's error is the agent's login having run out: ACP's auth_required (-32000), or an error saying so
 *  in words (Claude's adapter: "Failed to authenticate: OAuth session expired and could not be refreshed", #111). */
export function authFailed(e: { code?: number; message: string; data?: unknown }): boolean {
  return e.code === -32000 || /authenticat|oauth|not logged in|log ?in required|login required/i.test(`${e.message} ${errorText(e)}`)
}

/** The stream with every message appended to a recording as it passes, both ways. */
/** Claude's adapter's word on its background work and subagents (probe.ts INIT) */
const AIR = /^(async_task_|subagent_)/

/** The stream with every message the agent sends shown to `see` first, as it is on the wire. */
function tapped(s: acp.Stream, see: (m: acp.AnyMessage) => void): acp.Stream {
  return {
    readable: s.readable.pipeThrough(
      new TransformStream<acp.AnyMessage, acp.AnyMessage>({
        transform(m, c) {
          try {
            see(m)
          } catch {
            // a message read wrong here is still the SDK's to handle
          }
          c.enqueue(m)
        },
      }),
    ),
    writable: s.writable,
  }
}

function recorded(s: acp.Stream, write: (r: Recorded) => void): acp.Stream {
  const tap = (dir: "out" | "in") =>
    new TransformStream<acp.AnyMessage, acp.AnyMessage>({
      transform(m, c) {
        write({ dir, msg: m })
        c.enqueue(m)
      },
    })
  const out = tap("out")
  void out.readable.pipeTo(s.writable)
  return { readable: s.readable.pipeThrough(tap("in")), writable: out.writable }
}
