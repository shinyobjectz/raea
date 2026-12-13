// What Copy reference puts on the clipboard (src/menus/catalog.ts copy-ref; Shane 11-14: "when i rightclick a project
// or feed item or anything i want to have a copy ref that allows any agent to know exactly what thing i am talking
// about"): one line naming a thing in raea so that any agent, raea's own or one in a terminal, knows which it is and
// where it lives: what kind of thing, its name, its id, the project and workspace it's in, and its file or folder on
// this machine.
//   raea feed item "Hero cut" (i-acp-1) in project "Launch" (p-launch), workspace "Acme": /Users/me/Documents/raea/acme/projects/launch/.raea/feed/i-acp-1.json
import { existsSync } from "node:fs"
import path from "node:path"
import { fileOf } from "./feed-items.ts"
import { existingProjectDir } from "./projects.ts"
import type { RefAsk } from "../src/model/ref.ts"
import { root, slug } from "./workspace.ts"

export type { RefAsk }

const quoted = (s: string) => `"${s.replace(/\s+/g, " ").replace(/"/g, "'").trim()}"`

/** The line for `a`. Its place is left out when it isn't on disk (a sample item, a project not made yet), never guessed. */
export async function refOf(a: RefAsk): Promise<string> {
  const kind = String(a.kind ?? "").replace(/[^\w -]/g, "").trim() || "thing"
  const ws = a.workspace?.trim()
  let head = `raea ${kind}${a.name?.trim() ? ` ${quoted(a.name)}` : ""}${a.id && a.id !== a.name ? ` (${a.id})` : ""}`
  if (kind === "project" || kind === "workspace" || !a.project) head += ws && kind !== "workspace" ? ` in workspace ${quoted(ws)}` : ""
  else head += ` in project ${quoted(a.projectName || a.project)} (${a.project})${ws ? `, workspace ${quoted(ws)}` : ""}`
  const place = await placeOf(a, ws).catch(() => undefined)
  return place && existsSync(place) ? `${head}: ${place}` : head
}

async function placeOf(a: RefAsk, ws: string | undefined): Promise<string | undefined> {
  if (!ws) return undefined
  if (a.kind === "workspace") return path.join(await root(), slug(ws))
  if (!a.project) return undefined
  const dir = await existingProjectDir(ws, a.project)
  if (!dir) return undefined
  if (a.file) {
    const inside = path.resolve(dir, a.file)
    return inside.startsWith(dir + path.sep) || inside === dir ? inside : undefined
  }
  if (a.item) return fileOf(dir, a.item)
  return dir
}
