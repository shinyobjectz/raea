// A message for a session started outside raea while its terminal still has it open (Shane 11-14: "nothing confirms ...
// or interrupts the agent", and a reply in TarotChess's feed forked a copy of the session, so two agents edited the
// project at once). It goes to that session's own inbox, never to a copy: raea's hook hands it over after the session's
// next tool call and keeps its turn from ending until it has (raea engine/runtime/check/src/inbox.rs), and moves the inbox's
// read mark, which `told` reads to say the message was read. Once its terminal has closed, the chat takes the session
// up as itself (outside-chat.ts, acp/hub.ts).
import { readFileSync } from "node:fs"
import path from "node:path"
import { INBOX_DIR, INBOX_NAME, sendToInbox } from "./inbox.ts"
import { outsideOpen } from "./outside.ts"

/** The inbox a Claude Code session's `raea show` posts name (engine/cli/src/show.ts posterOf), by its session id. */
export const outsideInbox = (id: string) => `claude-code-${id.replace(/[^\w.-]/g, "").slice(0, 8)}`

/** Writes the person's words into the open session's inbox; `sent: false` when its terminal has closed. With `queue`,
 *  a closed session's inbox takes them too (`open: false`): raea's hook hands them over when it next starts (Shane
 *  11-28: "notes reach closed sessions"; engine/runtime/check hook.rs at SessionStart and UserPromptSubmit). */
export function tell(b: Record<string, unknown>, open: (id: string) => boolean = (id) => outsideOpen(id)): { sent: false } | { sent: true; inbox: string; open: boolean } {
  const { id, text, message, project, inbox } = b
  if (typeof id !== "string" || !id || typeof text !== "string" || !text.trim()) throw new Error("tell needs the session's id and the words")
  const live = open(id)
  if (!live && b.queue !== true) return { sent: false }
  const name = typeof inbox === "string" && INBOX_NAME.test(inbox) ? inbox : outsideInbox(id)
  sendToInbox(name, { kind: "message", text, ...(typeof message === "string" ? { message } : {}), ...(typeof project === "string" ? { project } : {}) })
  return { sent: true, inbox: name, open: live }
}

/** Whether a message is in an inbox, and whether the session has read past it (the hook's <inbox>.read mark). */
export function told(b: Record<string, unknown>): { told: boolean; read: boolean } {
  const { inbox, message } = b
  if (typeof inbox !== "string" || !INBOX_NAME.test(inbox) || typeof message !== "string") throw new Error("told needs an inbox and a message id")
  let text = ""
  try {
    text = readFileSync(path.join(INBOX_DIR(), `${inbox}.jsonl`), "utf8")
  } catch {
    return { told: false, read: false }
  }
  const at = text.indexOf(`"message":${JSON.stringify(message)}`)
  if (at < 0) return { told: false, read: false }
  const end = Buffer.byteLength(text.slice(0, text.indexOf("\n", at) + 1), "utf8")
  let mark = 0
  try {
    mark = Number(readFileSync(path.join(INBOX_DIR(), `${inbox}.read`), "utf8").trim()) || 0
  } catch {
    mark = 0
  }
  return { told: true, read: mark >= end }
}
