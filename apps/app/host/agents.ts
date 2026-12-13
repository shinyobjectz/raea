// A workspace's agents on disk (raea docs/agents.feature A6): agents/<id>.json in its raea workspace, so an agent the person makes is still there after a restart, travels with the workspace's git repo and
// can be read by any session working in it. An agent is a provider with more on top: a name, a colour, standing
// instructions, the tools it may use, and the model it runs (src/model/types.ts Agent, launch.model). raea ships none.
// POST /host/agents:
//   {op: "ls", workspace}          -> Agent[]   the workspace's agents, oldest first; none when it has no folder yet
//   {op: "put", workspace, agent}  -> Agent[]   writes one (new or changed), making the workspace's folder if needed
//   {op: "rm", workspace, id}      -> Agent[]
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { root, slug, workspaceDir } from "./workspace.ts"

/** What's kept of an agent: what it is, never its sessions. */
export interface SavedAgent {
  id: string
  name: string
  role: string
  hue: number
  instructions?: string
  launch?: { registry?: string; command: string; args: string[]; model?: string; options?: Record<string, string | boolean>; env?: Record<string, string>; extraArgs?: string[]; tools?: string[]; allowFolder?: boolean; approve?: boolean; mcp?: { name: string; source: string }[] }
  /** its face (src/model/looks.ts, docs/avatars.md): a collection's avatar in a tone */
  look?: { collection?: string; avatar: string; tone?: string }
  /** when it was made, which orders the list */
  made?: string
}

export type AgentsOp = { op: "ls"; workspace: string } | { op: "put"; workspace: string; agent: SavedAgent } | { op: "rm"; workspace: string; id: string }

const ID = /^[a-z0-9][a-z0-9-]{0,80}$/

/** An agent read from a file, or null when it isn't one (a hand-edited file gone wrong is skipped, not fatal). */
export function agentOf(raw: unknown): SavedAgent | null {
  if (!raw || typeof raw !== "object") return null
  const a = raw as Record<string, unknown>
  if (typeof a.id !== "string" || !ID.test(a.id) || typeof a.name !== "string" || !a.name.trim()) return null
  const hue = typeof a.hue === "number" && Number.isInteger(a.hue) && a.hue >= 0 && a.hue < 8 ? a.hue : 0
  const launch = a.launch && typeof a.launch === "object" ? (a.launch as SavedAgent["launch"]) : undefined
  // its look names a collection ("owner/name"), an avatar and a tone, each a short id; the page draws a fallback for
  // anything it doesn't have (a plugin's collection not installed here). An {animal, tone} from before 11-14 is read
  // as raea's animals
  const look = a.look as Record<string, unknown> | undefined
  const word = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,40}$/.test(v)
  const avatar = look && (look.avatar ?? look.animal)
  const collection = look && typeof look.collection === "string" && /^[a-z0-9][a-z0-9-]{0,40}\/[a-z0-9][a-z0-9-]{0,40}$/.test(look.collection) ? look.collection : undefined
  return {
    id: a.id,
    name: a.name.trim(),
    role: typeof a.role === "string" ? a.role : "",
    hue,
    ...(typeof a.instructions === "string" && a.instructions.trim() ? { instructions: a.instructions } : {}),
    ...(launch && typeof launch.command === "string" && Array.isArray(launch.args) ? { launch } : {}),
    ...(look && typeof look === "object" && word(avatar) ? { look: { ...(collection && { collection }), avatar, ...(word(look.tone) && { tone: look.tone }) } } : {}),
    ...(typeof a.made === "string" ? { made: a.made } : {}),
  }
}

/** The agents in a workspace folder, oldest first. */
export function readAgents(dir: string): SavedAgent[] {
  const folder = path.join(dir, "agents")
  let names: string[] = []
  try {
    names = readdirSync(folder).filter((n) => n.endsWith(".json"))
  } catch {
    return []
  }
  const out: { a: SavedAgent; at: string }[] = []
  for (const n of names) {
    const file = path.join(folder, n)
    try {
      const a = agentOf(JSON.parse(readFileSync(file, "utf8")))
      if (a) out.push({ a, at: a.made ?? statSync(file).mtime.toISOString() })
    } catch {
      // not JSON: skipped
    }
  }
  return out.sort((x, y) => x.at.localeCompare(y.at) || x.a.id.localeCompare(y.a.id)).map((x) => x.a)
}

/** Writes one agent, whole, renamed into place. */
export function writeAgent(dir: string, agent: SavedAgent) {
  const a = agentOf(agent)
  if (!a) throw new Error("an agent needs an id (lowercase letters, digits and dashes) and a name")
  const folder = path.join(dir, "agents")
  mkdirSync(folder, { recursive: true })
  const file = path.join(folder, `${a.id}.json`)
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, `${JSON.stringify({ ...a, made: a.made ?? new Date().toISOString() }, null, 2)}\n`)
  renameSync(part, file)
}

export function removeAgent(dir: string, id: string) {
  if (!ID.test(id)) throw new Error(`no agent ${id}`)
  rmSync(path.join(dir, "agents", `${id}.json`), { force: true })
}

/** POST /host/agents: the workspace's agents after the change asked for. */
export async function agents(b: AgentsOp): Promise<SavedAgent[]> {
  if (!b.workspace?.trim()) throw new Error("which workspace: its name")
  if (b.op === "ls") {
    // reading never makes the workspace's folder
    const dir = path.join(await root(), slug(b.workspace))
    return existsSync(dir) ? readAgents(dir) : []
  }
  const dir = await workspaceDir(b.workspace)
  if (b.op === "put") writeAgent(dir, b.agent)
  else if (b.op === "rm") removeAgent(dir, b.id)
  else throw new Error(`no agents op ${(b as { op: string }).op}: ls, put or rm`)
  return readAgents(dir)
}
