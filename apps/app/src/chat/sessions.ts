// Sessions (docs/organize.md, 11-07): every agent session in a workspace, as the sidebar lists them. A project's
// sessions are its tasks, newest first, under its folder; the workspace's own chats (`ws-<workspace>`, no project) are
// its Chats. A chat started on the New chat page is a session made here, on the provider or template picked (raea
// docs/agents.feature A1), in the project picked or the workspace; its first message waits in `firstPrompts` until its
// page opens the session and sends it.
import { nameFor } from "./naming"
import { world } from "@/model/data"
import type { Agent } from "@/model/types"
import type { Thread } from "@/settings/store"
import { host } from "@/onboarding/host"
import { chatProject, launchOf } from "./provider"
import { voiceOf } from "./voiceNote"
import { goalCommand, goalStart, newGoal } from "./goal"

/** First messages of chats started on the New chat page, by session id, sent once the session opens. */
export const firstPrompts = new Map<string, string>()
/** The feed message a first prompt carries (src/feed/messages.ts), by session id. */
export const firstMessages = new Map<string, string>()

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
