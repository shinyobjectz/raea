// A local workspace's turns, counted for usage statistics (raea docs/telemetry.feature TM1, TM4). v2 counted a turn
// where the host itself drove the agent (acp/hub.ts: agent_turn, first_turn_ok). Since v3 (0.1.10) a turn is raea
// cloud's own Bot talking ACP to the box server on this computer, through the WebSocket run.ts opens for it, and the
// host counted nothing: in 0.1.10 to 0.1.12's first days, 139 people's apps reported no turn at all, worked or failed,
// so nobody could tell a release whose agents ran from one whose agents didn't (11-29).
// Here the socket's own messages are read as they pass: a session/prompt request the Bot sends starts a turn, and the
// box's answer to that id ends it, with ACP's stop reason or the error's class. Never a word of either side is kept.
import { agentKind, errorClass, milestone, track } from "../telemetry.ts"

export interface Turn {
  agent: string
  ms: number
  stop: string
  error?: string
}

/** The agent a box socket runs, from its address (/v1/acp?agent=ID); "other" when it names none. */
export function agentOf(url: string): string {
  try {
    return agentKind(new URL(url).searchParams.get("agent") ?? "")
  } catch {
    return "other"
  }
}

/** A tap on one ACP socket: `sent` hears what the Bot sends, `got` what the box answers, `closed` the socket's end.
 *  `report` is told each turn once. */
export function turnTap(agent: string, report: (t: Turn) => void = told, now: () => number = Date.now) {
  const open = new Map<string, number>()
  const end = (id: string, stop: string, error?: string) => {
    const t0 = open.get(id)
    if (t0 === undefined) return
    open.delete(id)
    report({ agent, ms: now() - t0, stop, ...(error ? { error } : {}) })
  }
  const read = (d: unknown): { id?: unknown; method?: unknown; result?: { stopReason?: unknown }; error?: { message?: unknown } } | null => {
    if (typeof d !== "string") return null
    try {
      return JSON.parse(d) as never
    } catch {
      return null
    }
  }
  return {
    sent(d: unknown) {
      // only a prompt is read: everything else the Bot sends passes unparsed
      if (typeof d !== "string" || !d.includes('"session/prompt"')) return
      const m = read(d)
      if (m?.method === "session/prompt" && m.id !== undefined && m.id !== null) open.set(String(m.id), now())
    },
    got(d: unknown) {
      // an answer has an id and no method; the agent's own updates and requests (the many) are left unparsed
      if (!open.size || typeof d !== "string" || d.includes('"method"')) return
      const m = read(d)
      if (m?.id === undefined || m.id === null || !open.has(String(m.id))) return
      if (m.error) end(String(m.id), "failed", errorClass(String(m.error.message ?? "")))
      else end(String(m.id), typeof m.result?.stopReason === "string" ? m.result.stopReason.slice(0, 40) : "end_turn")
    },
    closed() {
      for (const id of [...open.keys()]) end(id, "failed", "closed")
    },
    /** turns begun and not ended */
    get waiting() {
      return open.size
    },
  }
}

/** A turn, as usage statistics hear it: the same event v2 sent, marked as a local workspace's. */
function told(t: Turn) {
  track("agent_turn", { agent: t.agent, ms: t.ms, stop: t.stop, where: "local", ...(t.error ? { error: t.error } : {}) })
  if (t.stop !== "failed" && t.stop !== "cancelled" && t.stop !== "refusal") milestone("first_turn_ok")
}
