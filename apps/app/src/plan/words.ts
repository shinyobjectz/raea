// A task as a person types it (the to-do list, a board card, the composer): its words, then @agent, #tag, due MM-DD
// and → item, the way a brief's task line read (brief/format.ts taskBody). Written into the plan by id
// (raea docs/plan.feature PL1c): an @name becomes the agent's id; a name no agent has is kept as @name until one does.
import { dayOf, type PlanEdit, type Task } from "@raea/task"
import { latest, taskBody } from "@/brief/format"
import { agentNamed, agentWorkspace, channelWorkspace, handleOf, RAEA, raeaAgent } from "@/model/agents"
import { world } from "@/model/data"
import { passes } from "@/model/rules"
import type { Agent, Item } from "@/model/types"

/** An agent named in a task, by id: the workspace's agent of that name, raea itself, or @name when there's none. */
export function agentRef(project: string, name: string): string {
  const ws = channelWorkspace(project)
  const n = name.replace(/^@/, "").toLowerCase()
  const a = agentNamed(ws, n)
  if (a) return a.id
  if (n === "raea" || n === "director") return raeaAgent(ws).id
  return `@${n}`
}

/** The agent a task names: by its id, or by an @name that an agent has taken since (or, only to show who, a sample's
 *  author of that name: it calls nobody). */
export function agentOf(project: string, ref: string): Agent | undefined {
  if (!ref.startsWith("@")) return world.agents.find((a) => a.id === ref)
  const ws = channelWorkspace(project)
  const h = handleOf(ref.slice(1))
  return agentNamed(ws, ref.slice(1)) ?? world.agents.find((a) => agentWorkspace(a) === ws && handleOf(a.name) === h)
}

/** A name to show for an agent a task names. */
export const nameOf = (project: string, ref: string) => agentOf(project, ref)?.name ?? ref.replace(/^@/, "")

export type NewTask = Extract<PlanEdit, { op: "add" }>

/** A typed line as a plan add, and the workspace's agents it names (to call into the channel). */
export function typedTask(project: string, line: string, more: Partial<NewTask> = {}): { edit: NewTask; agents: Agent[] } {
  const t = taskBody(line)
  const due = t.due && dayOf(t.due) ? t.due : undefined
  const title = (due || !t.due ? t.text : `${t.text} due ${t.due}`) || line.trim()
  const refs = t.agents.map((n) => agentRef(project, n))
  const edit: NewTask = {
    ...more,
    op: "add",
    title,
    ...(refs.length > 0 && { agents: [...new Set([...(more.agents ?? []), ...refs])] }),
    ...(t.tags.length > 0 && { tags: [...new Set([...(more.tags ?? []), ...t.tags])] }),
    ...(due && { deadline: due }),
    ...(t.item && { item: t.item }),
    ...(t.verb && { verb: t.verb }),
  }
  // only the workspace's own agents are called: an @name no agent has calls nobody
  return { edit, agents: refs.flatMap((r) => (r.startsWith("@") ? [] : (world.agents.find((a) => a.id === r) ?? []))).filter((a) => a.provider !== RAEA) }
}

/** Where a task stands: the newest version of its linked item says (a test by its result), else its own keyword.
 *  Undefined for a heading. */
export type Standing = "todo" | "making" | "review" | "done" | "dropped"
export function standing(t: Task, items: readonly Item[]): { state: Standing; item?: Item } | undefined {
  if (!t.state) return undefined
  if (t.state === "dropped") return { state: "dropped" }
  const item = t.item ? items.find((i) => i.id === latest(t.item!, items as Item[])) : undefined
  if (!item) return { state: t.state }
  if (item.type === "test") return { state: passes(item) ? "done" : item.status === "making" ? "making" : "review", item }
  const s = item.status
  return { state: s === "done" ? "done" : s === "making" ? "making" : s === "planned" ? "todo" : "review", item }
}

/** The last task of a plan that isn't under another task (of those `keep` takes): a new one goes after it, in the same
 *  stage. */
export const lastTopTask = (tasks: readonly Task[], keep: (t: Task) => boolean = () => true) => [...tasks].reverse().find((t) => (!t.parent || !tasks.some((x) => x.ref === t.parent)) && keep(t))

/** A tag compared the way the feed compares them: lower case, a dash and an underscore alike (a plan's tags have no dash). */
export const tagKey = (t: string) => t.toLowerCase().replace(/-/g, "_")
