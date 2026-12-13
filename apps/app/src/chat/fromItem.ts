// What the person sent an agent from an item, as the chat shows it (Shane 11-15: "make sure notes when sent to the
// agent appear on the chat ui ... so we always know that its just waiting or whatnot"): what it's on, and their own
// words or edits. The rest of the prompt (what the agent is asked to do with it, item ids, feed_post) is the agent's,
// and stays in what it's sent. A note's prompt is agent/notes.ts notePrompt; a sitting's edits, timeline/send.ts
// editsPrompt.

export interface FromItem {
  /** "a note" or "timeline edits" */
  kind: "note" | "edits"
  /** what it's on: the item's title, with the moment or place a note is pinned to */
  on: string
  /** the person's words (a note), or the edits as numbered lines */
  words: string
}

const NOTE = /^A note on "(.*?)" \(item [^)\n]+\)(?: at (.+?))?:\n([\s\S]*?)\n\nMake the next version for this note with raea/
const EDITS = /^Edits made by hand on the timeline of "(.*?)" \(item [^)\n]+\)\./

/** Whether a prompt (or the first chunk of one, as a replayed session sends it) was sent from an item. */
export const startsFromItem = (text: string) => text.startsWith("A note on \"") || text.startsWith("Edits made by hand on the timeline of \"")

export function fromItem(prompt: string): FromItem | null {
  const note = NOTE.exec(prompt)
  if (note) return { kind: "note", on: note[2] ? `${note[1]} at ${note[2]}` : note[1], words: note[3].trim() }
  const edits = EDITS.exec(prompt)
  if (!edits) return null
  const steps = prompt.split("\n").filter((l) => /^\d+\. /.test(l))
  return { kind: "edits", on: edits[1], words: steps.length ? steps.join("\n") : "Edits on its timeline" }
}

/** The line a message sent from an item shows as, in a list that has room for one (a queued message). */
export const fromItemLine = (f: FromItem) => `${f.kind === "note" ? "Note" : "Timeline edits"} on ${f.on}: ${f.words.split("\n")[0]}${f.words.includes("\n") ? " …" : ""}`

// The session something was just sent to from outside its chat (a note on an item, a sitting's edits, a feed
// message), for the shell to show that chat: what was sent shows there at once, sending, delivered, or waiting with
// Send now, instead of in a chat nobody has open.
const told = new Set<(conn: string) => void>()

export function sentTo(conn: string) {
  for (const f of told) f(conn)
}

export function onSentTo(f: (conn: string) => void) {
  told.add(f)
  return () => void told.delete(f)
}
