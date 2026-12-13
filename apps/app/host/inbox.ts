// What a person sends on an item posted from outside raea (raea docs/agents.feature A3b): one JSON line per send,
// appended to ~/.raea/inbox/<inbox>.jsonl, the file the posting session follows (`tail -n0 -F`, or its harness's
// monitor). The item names the inbox in its `by`; the page sends here (POST /host/inbox {inbox, line}).
import { appendFileSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

export const INBOX_DIR = () => process.env.RAEA_INBOX_DIR ?? path.join(homedir(), ".raea", "inbox")

/** an inbox's name: letters, digits, dot, dash and underscore, so it's a file name and nothing else */
export const INBOX_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** Appends one line to the inbox; answers with the file and the line written. */
export function sendToInbox(inbox: unknown, line: unknown): { file: string; line: string } {
  if (typeof inbox !== "string" || !INBOX_NAME.test(inbox) || inbox.includes("..")) throw new Error(`not an inbox name: ${JSON.stringify(inbox)}`)
  if (!line || typeof line !== "object" || Array.isArray(line)) throw new Error("a line is an object")
  const dir = INBOX_DIR()
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${inbox}.jsonl`)
  const text = JSON.stringify({ ...line, when: new Date().toISOString() })
  appendFileSync(file, `${text}\n`)
  return { file, line: text }
}
