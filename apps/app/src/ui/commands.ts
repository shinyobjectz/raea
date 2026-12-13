// The slash commands each agent offers (ACP available_commands_update), remembered on this machine by the agent's
// launch (kimi, claude-acp…), so a composer can suggest them before its session has opened (New chat). Kept in
// localStorage: a convenience, never needed; with none remembered, / suggests nothing until the agent lists its own.
import { useSyncExternalStore } from "react"
import { commandOf, type AgentCommand, type SessionUpdate } from "@/acp/protocol"

const KEY = "raea.commands"
const subs = new Set<() => void>()
let cache: Record<string, AgentCommand[]> | undefined

function all(): Record<string, AgentCommand[]> {
  if (cache) return cache
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, AgentCommand[]>
  } catch {
    cache = {}
  }
  return cache
}

/** The commands a session's agent listed last, if it listed any. */
export function commandsIn(updates: SessionUpdate[]): AgentCommand[] | undefined {
  for (let i = updates.length - 1; i >= 0; i--) {
    const u = updates[i]
    if (u.sessionUpdate === "available_commands_update") return u.availableCommands
  }
  return undefined
}

/** Keeps an agent's commands, by its launch key, when they changed. */
export function rememberCommands(key: string, list: AgentCommand[]) {
  const was = all()[key]
  if (was && JSON.stringify(was) === JSON.stringify(list)) return
  cache = { ...all(), [key]: list }
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    // no storage here: kept for this page only
  }
  subs.forEach((f) => f())
}

/** The commands remembered for an agent's launch key, outside React (a session deciding how to send one). */
export function rememberedCommands(key: string): AgentCommand[] {
  return all()[key] ?? EMPTY
}

/** A slash command the agent runs, so it goes as the whole prompt and shows as run: one the agent lists, or any /name
 *  while it has listed none. "/tmp is full" to an agent that lists no "tmp" is words. */
export function agentCommand(text: string, listed: AgentCommand[] | undefined) {
  const c = commandOf(text)
  if (!c) return null
  return !listed?.length || listed.some((x) => x.name.toLowerCase() === c.name.toLowerCase()) ? c : null
}

/** The commands remembered for an agent's launch key. */
export function useRememberedCommands(key: string | undefined): AgentCommand[] {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => (key ? (all()[key] ?? EMPTY) : EMPTY),
  )
}
const EMPTY: AgentCommand[] = []
