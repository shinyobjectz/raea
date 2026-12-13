// What a project folder on disk is filed under in the Mac's raea cloud (Shane 11-24: "projects now have relationships or
// tags", raea cloud's: a client, with a board showing it). A folder names its client in its workspace's .raea/workspace
// (`project.<name>.client`, written by `raea project new NAME --client C` or `raea project tag --client C`); with none,
// it is its own client, named for its tree's top project (an old workspace's `parent`, which nothing writes any more,
// is read as "the same client as the parent"). Used by migrate.ts (a project moved in) and shown.ts (`raea show`), so
// both file a folder's work under the same client.
import { titleOf as v2Title } from "../projects.ts"
import path from "node:path"
import { topOf } from "./migrate.ts"

type Call = <J = any>(ws: string, method: string, p: string, body?: unknown) => Promise<J>

/** the client a folder of a workspace file names: its own key, else its tree's top project's, else that top's title */
export function clientNameOf(wsDir: string, projects: { name: string; keys: Record<string, string> }[], name: string): { name: string; top: string; named: boolean } | null {
  const p = projects.find((x) => x.name === name || (x.keys.path && path.basename(x.keys.path) === name))
  if (!p) return null
  const tops = topOf(projects.map((x) => ({ name: x.name, parent: x.keys.parent })))
  const top = tops.get(p.name) ?? p.name
  const own = p.keys.client?.trim() || projects.find((x) => x.name === top)?.keys.client?.trim()
  if (own) return { name: own.slice(0, 200), top, named: true }
  const t = projects.find((x) => x.name === top)
  return { name: ((t?.keys.path && v2Title(path.join(wsDir, t.keys.path))) || top).slice(0, 200), top, named: false }
}

/** a client of the workspace: `known` while it's still there (it may have been renamed since), else the one of that
 *  name (any case), else a new one with a board showing it */
export async function clientNamed(call: Call, ws: string, name: string, known?: string): Promise<string> {
  const list = await call<{ data: { id: string; name: string }[] }>(ws, "GET", "/v1/clients")
  const have = list.data.find((c) => c.id === known) ?? list.data.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase())
  if (have) return have.id
  const id = (await call<{ id: string }>(ws, "POST", "/v1/clients", { name, kind: "client" })).id
  await call(ws, "POST", "/v1/boards", { name, tags: { clients: [id] } })
  return id
}
