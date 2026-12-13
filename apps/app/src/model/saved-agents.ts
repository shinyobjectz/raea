// The workspace's agents as its folder keeps them (host/agents.ts: agents/<id>.json), read into the world when the
// workspace opens and written back on every change, so an agent the person makes outlives the page (raea
// docs/agents.feature A6b). Only the person's agents are kept: never a provider a chat runs on bare, and never the sample
// content's authors.
import { world } from "./data"
import type { Agent } from "./types"
import { DEFAULT_WORKSPACE, workspaceNameOf } from "./workspace"

interface Saved {
  id: string
  name: string
  role: string
  hue: number
  instructions?: string
  launch?: Agent["launch"]
  look?: Agent["look"]
}

async function call(body: Record<string, unknown>): Promise<Saved[]> {
  const r = await fetch("/host/agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return r.json() as Promise<Saved[]>
}

const nameOf = (ws: string) => workspaceNameOf(`ws-${ws}`)
const read = new Set<string>()

/** Reads the workspace's agents from its folder into the world, once a page load. True when any came in. */
export async function hydrateAgents(ws: string): Promise<boolean> {
  if (read.has(ws)) return false
  read.add(ws)
  const saved = await call({ op: "ls", workspace: nameOf(ws) }).catch(() => (read.delete(ws), [] as Saved[]))
  let added = false
  for (const s of saved) {
    if (world.agents.some((a) => a.id === s.id)) continue
    world.agents.push({ ...s, workspace: ws === DEFAULT_WORKSPACE.id ? undefined : ws })
    added = true
  }
  return added
}

/** Writes the agent to its workspace's folder. A page with no host (the web build, a test) keeps it for the page load. */
export function saveAgent(a: Agent): Promise<void> {
  if (a.provider || a.sample) return Promise.resolve()
  const ws = a.workspace ?? DEFAULT_WORKSPACE.id
  const agent: Saved = { id: a.id, name: a.name, role: a.role, hue: a.hue, ...(a.instructions ? { instructions: a.instructions } : {}), ...(a.launch ? { launch: a.launch } : {}), ...(a.look ? { look: a.look } : {}) }
  return call({ op: "put", workspace: nameOf(ws), agent }).then(
    () => undefined,
    (e: Error) => console.warn(`agent ${a.name} not saved: ${e.message}`),
  )
}

/** A new agent's id: its name and when, so two made in different page loads never meet. */
export const agentId = (name: string) => `a-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "agent"}-${Date.now().toString(36)}`
