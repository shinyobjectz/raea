// What the person writes to a session started outside raea while its terminal still has it open goes to that session,
// never to a copy of it (raea docs/feed-tasks.feature FT3d; Shane 11-14: a reply in TarotChess's feed forked one and two
// agents edited the project at once). Kept apart from outside.ts so the session code can ask without a cycle.

/** A session still open in its terminal, by the chat it is here: what's written to it goes to it (tellOutside). */
export interface Tellable {
  id: string
  name: string
  inbox?: string
}
const followed = new Map<string, Tellable>()

/** The open terminal session a chat only follows, when it is one: its next message goes to that session. */
export const followedOf = (conn: string) => followed.get(conn)

/** The person's own words in a prompt the feed wrapped for an agent in raea (messagePrompt, taskPrompt, globalPrompt). */
export const ownWords = (prompt: string) => prompt.replace(/\n\n\((?:A message from|A task from|Asked from)[\s\S]*\)\s*$/, "")

/** Writes the person's words to a session still open in its terminal, never a copy of it (Shane 11-14: a reply forked
 *  one and two agents edited TarotChess at once): its inbox, which raea's hook hands it after its next tool call
 *  (host/outside-tell.ts). False when its terminal has closed: the chat then takes the session up as itself. */
export async function tellOutside(conn: string, to: Tellable | undefined, words: string, message?: string, project?: string): Promise<boolean> {
  const t = to ?? followed.get(conn)
  if (!t) return false
  const r = await fetch("/host/outside", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "tell", id: t.id, inbox: t.inbox, text: words, message, project }) }).catch(() => undefined)
  const sent = !!r?.ok && !!((await r.json()) as { sent?: boolean }).sent
  if (!sent) followed.delete(conn)
  return sent
}

/** Marks a chat as an open terminal session it only follows, or as no longer one. */

export function setFollowed(conn: string, t: Tellable | undefined) {

  if (t) followed.set(conn, t)

  else followed.delete(conn)

}
