// Sessions (docs/organize.md, 11-07): every agent session in a workspace, as the sidebar lists them. A project's
// sessions are its tasks, newest first, under its folder; the workspace's own chats (`ws-<workspace>`, no project) are
// its Chats. A chat started on the New chat page is a session made here, on the provider or template picked (raea
// docs/agents.feature A1), in the project picked or the workspace; its first message waits in `firstPrompts` until its
// page opens the session and sends it.
import { nameFor } from "./naming"
import { world } from "@/model/data"
import { membersIn } from "@/model/agents"
import type { Agent, Connection } from "@/model/types"
import { channelsIn } from "@/model/workspace"
import type { Thread } from "@/settings/store"
import { host } from "@/onboarding/host"
import { chatProject, launchOf, memberOf } from "./provider"
import { voiceOf } from "./voiceNote"
import { goalCommand, goalStart, newGoal } from "./goal"

export interface SessionRow {
  conn: Connection
  agent: Agent
  title: string
  /** the project it works in, or undefined for one of the workspace's own chats */
  project?: string
  thread?: Thread
  /** for ordering: when it was last written to, else made */
  when: string
}

/** Opens again the sessions made on this machine that the world doesn't have yet (sessions live in the page). */
export function reopenThreads(ws: string, threads: Record<string, Thread>, primary?: string) {
  for (const [id, t] of Object.entries(threads))
    if (t.workspace === ws && !world.connections.some((c) => c.id === id)) world.connections.push({ id, agent: memberOf(ws, t.agent, primary)?.id ?? t.agent, project: t.project })
}

/** Every session in the workspace, newest first, archived ones included (`thread.archived`). */
export function sessionsIn(ws: string, archived: Record<string, string>, threads: Record<string, Thread>): SessionRow[] {
  const own = chatProject(ws)
  const projects = new Map(channelsIn(ws, archived).map((p) => [p.id, p]))
  const agents = new Map(membersIn(ws).map((a) => [a.id, a]))
  const out: SessionRow[] = []
  for (const conn of world.connections) {
    const agent = agents.get(conn.agent)
    if (!agent) continue
    const t = threads[conn.id]
    const inWorkspace = conn.project === own
    const p = projects.get(conn.project)
    if (!inWorkspace && !p) continue
    // the workspace's chats are only those written in (one opened by a page and never used isn't a chat)
    if (inWorkspace && !t) continue
    out.push({
      conn,
      agent,
      project: p?.id,
      thread: t,
      // a task's name: what it was asked first, else what it's working on, else its agent
      title: t?.title ?? conn.working?.on ?? (inWorkspace ? "Workspace setup" : agent.name),
      when: t?.last ?? t?.created ?? conn.working?.since ?? "",
    })
  }
  return out.sort((a, b) => b.when.localeCompare(a.when))
}

/** First messages of chats started on the New chat page, by session id, sent once the session opens. */
export const firstPrompts = new Map<string, string>()
/** The feed message a first prompt carries (src/feed/messages.ts), by session id. */
export const firstMessages = new Map<string, string>()

/** Sends a session's held first message, once: the session's page and the feed's task runner both offer it. */
export function sendFirst(id: string, s: { prompt(text: string, message?: string): void }) {
  const text = firstPrompts.get(id)
  if (text === undefined) return
  firstPrompts.delete(id)
  const message = firstMessages.get(id)
  firstMessages.delete(id)
  s.prompt(text, message)
}

/** A chat's name from what was first written in it (naming.ts) */
export const titleOf = (text: string) => nameFor(text)

/** A better name, asked of the lightest model of the provider the chat runs on (the host's ai-name-chat: a session of
 *  its own, opened and closed for the one ask). The rule's name shows until it answers and stays when it doesn't; a
 *  name the person gave, or one changed since, is left alone. A message of a few words is its own name already. */
export function nameByProvider(id: string, registry: string, text: string, setThread: (id: string, f: (t: Thread | undefined) => Thread) => void) {
  const rule = titleOf(text)
  if (!registry || text.trim().split(/\s+/).length < 5) return
  void host<{ name?: string }>("/host/onboard", { op: "ai-name-chat", id: registry, text }).then(
    (r) => r.name && setThread(id, (t) => (t && !t.renamed && t.title === rule ? { ...t, title: r.name! } : (t as Thread))),
    () => {},
  )
}

/** Makes a new session with the member (a provider or a template) in the project (or the workspace when none) and
 *  holds its first message. */
export function startChat(
  ws: string,
  member: Agent,
  project: string | undefined,
  text: string,
  setThread: (id: string, f: (t: Thread | undefined) => Thread) => void,
  model?: string,
): string {
  const where = project ?? chatProject(ws)
  const id = `c-${member.id}-${where}-${Date.now().toString(36)}`
  world.connections.push({ id, agent: member.id, project: where })
  const now = new Date().toISOString()
  // a first line that is raea's /goal sets the chat's goal (chat/goal.ts), as it does in the chat's own box: before,
  // it went to the agent as words and nothing kept it going (Shane's four /goal chats, 11-15 and 11-16)
  const cmd = goalCommand(text)
  const goal = cmd?.op === "set" ? newGoal(cmd.text, now) : undefined
  // named by what the person said: a voice note's words, without the line for the agent; a goal by its condition
  const said = goal?.text ?? voiceOf(text)?.words ?? text
  setThread(id, () => ({ workspace: ws, agent: member.id, project: where, created: now, last: now, title: titleOf(said), chat: true, ...(model ? { model } : {}), ...(goal ? { goal } : {}) }))
  firstPrompts.set(id, goal ? goalStart(goal) : text)
  nameByProvider(id, launchOf(member).registry ?? "", said, setThread)
  return id
}
