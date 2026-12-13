// What a chat runs on (raea docs/agents.feature A1): a provider, bare (an ACP agent from the registry: Kimi, Claude,
// ChatGPT, Gemini, OpenCode), or one of the workspace's agent templates on top of one. A chat outside every project is
// the workspace's own session (`ws-<workspace>`), never mixed with sessions in projects.
//
// There is no default: a chat runs on what the person picked, here or as the primary (Settings → Agents, or Your AI in
// onboarding). Until they have picked, nothing starts; the place they asked from shows the pick (chat/PickPrimary.tsx).
// A default was Kimi, the catalog's first, and put people who had picked Claude on it (Shane 11-14).
import { world } from "@/model/data"
import { agentsIn, providerAgent } from "@/model/agents"
import type { Agent, Launch } from "@/model/types"
import { PLUGINS } from "@/plugins/catalog"

/** The providers a chat can run on bare, Kimi first in the menus (memory feed-agent-model): the ACP plugins' presets. */
export const PROVIDERS: { id: string; name: string }[] = PLUGINS.flatMap((p) => (p.how.kind === "acp" ? [{ id: p.how.preset, name: p.name }] : [])).sort(
  (a, b) => Number(b.id === "kimi") - Number(a.id === "kimi"),
)

/** A provider by id, with its name; one the catalog doesn't know keeps its id as its name. */
export const providerNamed = (id: string) => PROVIDERS.find((p) => p.id === id) ?? { id, name: id }

/** The provider in the workspace, as a chat's member (model/agents providerAgent). */
export const provider = (workspace: string, id: string) => {
  const p = providerNamed(id)
  return providerAgent(workspace, p.id, p.name, 5)
}

/** What `on` names (a provider's id or one of the person's agents) while it's still here; nothing when it names
 *  nothing (never picked, or an agent since deleted). */
export function chatMember(workspace: string, on?: string): Agent | undefined {
  if (!on) return undefined
  const template = agentsIn(workspace).find((a) => a.id === on)
  if (template) return template
  return PROVIDERS.some((p) => p.id === on) ? provider(workspace, on) : undefined
}

/** The primary (raea docs/agents.feature A6a): what the workspace's own chats run on, at its root, and every chat,
 *  feed message and task where the person picks nothing else. A provider on a model, or one of the person's agents;
 *  set in Settings → Agents or Your AI (settings.chatOn, and chatModel for the provider's model). No member until it is
 *  picked: the caller asks for one (chat/PickPrimary.tsx), never runs something the person didn't choose. */
export function primaryOf(workspace: string, s: { chatOn?: string; chatModel?: Record<string, string> }): { member?: Agent; model?: string } {
  const member = chatMember(workspace, s.chatOn)
  // an agent runs its own model (launch.model); a provider, the one picked for it
  return { member, model: member?.provider ? s.chatModel?.[member.provider] : undefined }
}

/** What a chat in this project starts on: the project's own AI (settings.projectOn, Edit project) while it can still
 *  be found, else the primary. With neither, nothing: the chat asks for a pick. */
export function projectPick(workspace: string, s: { chatOn?: string; chatModel?: Record<string, string>; projectOn?: Record<string, { on?: string; model?: string }> }, project?: string): { on?: string; model?: string } {
  const own = project ? s.projectOn?.[project] : undefined
  if (own?.on && chatMember(workspace, own.on)) return own
  return { on: s.chatOn, model: primaryOf(workspace, s).model }
}

/** A bare provider a chat runs on, not a template and not raea itself. */
export const isProvider = (a: Agent) => !!a.provider && a.provider !== "raea"

/** Where a workspace chat works: the workspace, not a project. Also its folder's name (host/acp/hub.ts workdir). */
export const chatProject = (workspace: string) => `ws-${workspace}`

/** How a chat with this member starts: its own launch, else its provider's preset (an agent with neither has no AI to
 *  start, and says so when it's asked, rather than running on another). */
export const launchOf = (a: Agent): Launch => a.launch ?? { registry: a.provider ?? "", command: "", args: [] }

/** A thread's member by id, made again if this page load hasn't made it: a provider (`p-<id>-<workspace>`), or the
 *  Director a chat made before 11-09 (`a-director-<workspace>`), whose chats go on with the primary when there is one. */
export function memberOf(workspace: string, id: string, primary?: string): Agent | undefined {
  const found = world.agents.find((a) => a.id === id)
  if (found) return found
  const suffix = `-${workspace}`
  if (id.startsWith("p-") && id.endsWith(suffix)) return provider(workspace, id.slice(2, -suffix.length))
  if (id === `a-director${suffix}`) return chatMember(workspace, primary)
  return undefined
}
