// A task as a person types it (the to-do list, a board card, the composer): its words, then @agent, #tag, due MM-DD
// and → item, the way a brief's task line read (brief/format.ts taskBody). Written into the plan by id
// (raea docs/plan.feature PL1c): an @name becomes the agent's id; a name no agent has is kept as @name until one does.
import { agentNamed, channelWorkspace, raeaAgent } from "@/model/agents"

/** An agent named in a task, by id: the workspace's agent of that name, raea itself, or @name when there's none. */
export function agentRef(project: string, name: string): string {
  const ws = channelWorkspace(project)
  const n = name.replace(/^@/, "").toLowerCase()
  const a = agentNamed(ws, n)
  if (a) return a.id
  if (n === "raea" || n === "director") return raeaAgent(ws).id
  return `@${n}`
}
