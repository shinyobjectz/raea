import type { SessionUpdate } from "./protocol"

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

/** A message the person sent while the agent was on a turn, waiting for it to end. */
export interface Queued {
  id: string
  text: string
  /** the feed message it came from (a MessageItem) */
  message?: string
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
