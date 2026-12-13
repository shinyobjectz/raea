// A task written in a project's feed is taken at once (Shane 11-09: "make sure the task gets picked up right away"):
// it starts a session in the project on what New chat runs on, or on the agent template the task @names, with the
// task as its first message. Sessions live in the page and open with a page that shows them; the task runner
// (TaskRunner.tsx) opens these in the background, so the task is taken the moment it's written, whatever the person
// looks at next, and its page, opened later, is the same session.
import { useSyncExternalStore } from "react"
import type { Agent } from "@/model/types"
import type { Thread } from "@/settings/store"
import { sentTo } from "@/chat/fromItem"
import { firstMessages, firstPrompts, startChat } from "@/chat/sessions"
import { sessionOf } from "@/acp/session"

export interface Started {
  /** its session: a connection in the project, a task in the sidebar */
  conn: string
  project: string
  /** what the person wrote */
  text: string
  /** who took it: the provider's or template's name */
  by: string
}

const started = new Map<string, Started>()
const subs = new Set<() => void>()
let rev = 0
const changed = () => ((rev += 1), subs.forEach((f) => f()))
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))

/** Starts the task's session on the member and has the runner open it now; answers with the session's id. */
export function startTask(ws: string, member: Agent, project: string, text: string, setThread: (id: string, f: (t: Thread | undefined) => Thread) => void, prompt = text, message?: string, model?: string): string {
  // an ask from the Inbox has no project: its session works in the workspace's own folder and is filed under `global`
  const global = project === GLOBAL
  const conn = startChat(ws, member, global ? undefined : project, text, setThread, model)
  if (global) setThread(conn, (t) => ({ ...(t as Thread), tags: [GLOBAL] }))
  firstPrompts.set(conn, prompt)
  if (message) firstMessages.set(conn, message)
  started.set(conn, { conn, project, text, by: member.name })
  changed()
  sentTo(conn)
  return conn
}

/** Sends a feed message on to a session already started (the chat the feed's conversation is in): at once when it's
 *  open in the page, else held as its first message and opened by the runner, which sends it. */
export function continueTask(conn: string, project: string, text: string, by: string, prompt: string, message?: string) {
  const s = sessionOf(conn)
  if (s) s.prompt(prompt, message)
  else {
    firstPrompts.set(conn, prompt)
    if (message) firstMessages.set(conn, message)
  }
  started.set(conn, { conn, project, text, by })
  changed()
  sentTo(conn)
}

/** What an ask across the workspace is filed under in place of a project (Shane 11-10: "it just goes to an agent
 *  without a project and is overarching. but make sure it has a default global tag for project"). */
export const GLOBAL = "global"

/** The first message of an ask from the Inbox: the person's words, and that no one project is its place. */
export const globalPrompt = (words: string, voice?: boolean) =>
  `${words}\n\n(Asked from the Inbox${voice ? ", said as a voice note and transcribed, so allow for a misheard word" : ""}, across the whole workspace: it is filed under "global", not under one project. Start on it now. Work in the project it belongs to when it has one, and post what you make to that project's feed with feed_post; say in a line what you did.)`

/** The tasks started in this page load, oldest first: what the runner keeps open. */
export function useStarted(): Started[] {
  useSyncExternalStore(subscribe, () => rev)
  return [...started.values()]
}

/** The first message a feed task sends: the person's words, and where what it makes goes. */
export const taskPrompt = (words: string, projectName: string) =>
  `${words}\n\n(A task from ${projectName}'s feed. Start on it now; post what you make to the feed with feed_post, and say in a line what you did.)`
