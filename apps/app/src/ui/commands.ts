// The slash commands each agent offers (ACP available_commands_update), remembered on this machine by the agent's
// launch (kimi, claude-acp…), so a composer can suggest them before its session has opened (New chat). Kept in
// localStorage: a convenience, never needed; with none remembered, / suggests nothing until the agent lists its own.
import { useSyncExternalStore } from "react"
import { commandOf, type AgentCommand } from "@/acp/protocol"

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
