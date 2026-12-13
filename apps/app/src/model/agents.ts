// Agents belong to the workspace; channels call them (docs/organize.md). A call opens the agent's session in that
// channel: a Connection, which is how the feed knows who posted and where the agent works (the channel's folder and
// About). The same agent called in two channels has two sessions and one name.
import { world } from "./data"
import type { Agent, Connection, Project } from "./types"
import { DEFAULT_WORKSPACE, workspaceOf } from "./workspace"

export const agentWorkspace = (a: Agent) => a.workspace ?? DEFAULT_WORKSPACE.id

/** The workspace's agents, oldest first: the templates the person made (raea docs/agents.feature A2), never a
 *  provider a chat runs on bare or an author in the sample content. */
export const agentsIn = (workspace: string): Agent[] => world.agents.filter((a) => agentWorkspace(a) === workspace && !a.provider && !a.sample)

/** Everyone a session in the workspace can be with: its agents and the providers its chats run on. */
export const membersIn = (workspace: string): Agent[] => world.agents.filter((a) => agentWorkspace(a) === workspace && !a.sample)

/** The workspace an item's channel belongs to. */
export const channelWorkspace = (project: string) => {
  const p = world.projects.find((x) => x.id === project)
  return p ? workspaceOf(p) : DEFAULT_WORKSPACE.id
}

/** An agent's session in a channel, if the channel has called it. */
export const sessionIn = (agent: string, project: string): Connection | undefined => world.connections.find((c) => c.agent === agent && c.project === project)

/** The channel calls the agent: its session there, opened now if this is the first call. Mutates the world; the store
 *  bumps its revision around it (store.call). */
export function openSession(agent: string, project: string): Connection {
  const found = sessionIn(agent, project)
  if (found) return found
  const c: Connection = { id: `c-${agent}-${project}`, agent, project }
  world.connections.push(c)
  return c
}

/** The channels an agent has been called in, most recently opened last. */
export const channelsOf = (agent: string): Project[] =>
  world.connections.filter((c) => c.agent === agent).flatMap((c) => world.projects.find((p) => p.id === c.project) ?? [])

/** A name as an @mention writes it: lower case, its spaces and dashes gone ("@claude-code" is Claude Code). */
export const handleOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "")

/** The workspace's agent an @mention names (Shane 11-14: "taggable in feed/inbox so i can send something to one of my
 *  agents"): one of the person's agents first, else an AI a chat runs on (the primary's, by its name). Never raea
 *  itself, whose @raea is the planner's. */
export const agentNamed = (workspace: string, name: string) => {
  const h = handleOf(name)
  return agentsIn(workspace).find((a) => handleOf(a.name) === h) ?? membersIn(workspace).find((a) => a.provider && a.provider !== RAEA && handleOf(a.name) === h)
}

/** raea itself: who the brief's planner and the critique post as (A2b). */
export const RAEA = "raea"

/** What the person calls each AI, by provider id (settings.names, Shane 11-14: let people name their agent in
 *  onboarding): set from the settings store as it changes, read here where an AI's member is made. */
let names: Record<string, string> = {}
export const rememberNames = (n: Record<string, string> | undefined) => void (names = n ?? {})
/** The name an AI goes by: the person's for it, else its own ("Claude"). raea itself is always raea. */
export const calledOf = (provider: string, own: string) => (provider === RAEA ? own : names[provider]?.trim() || own)

/** What a chat runs on with no template (A1): the provider in the workspace, an ACP registry id or raea, made the first
 *  time it's needed. It has the name the person calls it by (else the provider's own) and its launch, no instructions,
 *  and isn't one of the workspace's agents. */
export function providerAgent(workspace: string, provider: string, name: string, hue: number): Agent {
  const id = `p-${provider}-${workspace}`
  const called = calledOf(provider, name)
  const found = world.agents.find((a) => a.id === id)
  if (found) {
    // renamed since it was made: the same member, its new name
    if (found.name !== called) found.name = called
    return found
  }
  const agent: Agent = {
    id,
    name: called,
    role: provider === RAEA ? "plans, asks and reviews" : "",
    workspace: workspace === DEFAULT_WORKSPACE.id ? undefined : workspace,
    hue,
    provider,
    ...(provider === RAEA ? {} : { launch: { registry: provider, command: "", args: [] } }),
  }
  world.agents.push(agent)
  return agent
}

/** raea itself in the workspace. */
export const raeaAgent = (workspace: string) => providerAgent(workspace, RAEA, RAEA, 5)
