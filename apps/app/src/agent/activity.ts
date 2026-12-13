// Whether an agent is working, kept true to life (Shane, 11-09: "they just are always spinning even when its not
// actually doing anything"). A connection's `working` is live state, never data: it's set while a turn really runs
// (an ACP session's turn, via onTurn, or one of the feed's own flows through the store's setWorking) and cleared when
// it ends. A world file can't say an agent is working, since nothing runs across a reload, so `working` is dropped on
// load (data.ts, inline there so the world loads with no session code). The marks read it through rules.ts agentState: working turns the arc, waiting frames
// the square, idle is the square alone.
import { onTurn } from "@/acp/session"
import type { Connection } from "@/model/types"

/** What a turn's label says: the start of what the agent was asked, on one line. */
export function turnLabel(asked: string): string {
  const line = asked.replace(/\s+/g, " ").trim()
  if (!line) return "Answering"
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line
}

/** Mirrors every session's turns onto its connection's `working`, and calls `changed` so the views re-read. A
 *  connection a feed flow already marked working (the Director storyboarding) keeps that flow's label, and the turn
 *  ending doesn't clear it: the flow clears its own. Returns the unsubscribe. */
export function trackTurns(connections: () => Connection[], changed: () => void): () => void {
  const mine = new Set<string>()
  return onTurn((connection, busy, asked) => {
    const c = connections().find((x) => x.id === connection)
    if (!c) return
    if (busy) {
      if (c.working) return
      c.working = { since: new Date().toISOString(), on: turnLabel(asked) }
      mine.add(connection)
    } else {
      if (!mine.delete(connection)) return
      c.working = undefined
    }
    changed()
  })
}
