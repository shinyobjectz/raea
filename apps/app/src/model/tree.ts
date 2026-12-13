// Projects inside projects (Shane 11-09: "composable projects within projects... the feed and source would be
// overarching to all sub projects... a taxonomy thing... easy to swap and dnd the folders"). A project names its parent
// (Project.parent, kept in the workspace's .raea/workspace as project.<name>.parent: host/projects.ts); nothing moves on
// disk. A parent's feed and Source take in everything below it. Pure, over a list of projects, so it's tested alone.
import type { Project } from "./types"

type P = Pick<Project, "id" | "parent" | "workspace">

const byId = (among: readonly P[]) => new Map(among.map((p) => [p.id, p]))

/** The projects right inside `id`, in the order given. */
export const childrenOf = <T extends P>(id: string, among: readonly T[]): T[] => among.filter((p) => p.parent === id && p.id !== id)

/** Every project below `id`, nearest first. A loop in the data (it shouldn't happen) is walked once. */
export function descendantsOf(id: string, among: readonly P[]): string[] {
  const out: string[] = []
  const seen = new Set([id])
  for (let next = [id]; next.length; ) {
    const kids = next.flatMap((n) => childrenOf(n, among).map((p) => p.id)).filter((k) => !seen.has(k))
    kids.forEach((k) => seen.add(k))
    out.push(...kids)
    next = kids
  }
  return out
}

/** The projects `id` is inside, its parent first, up to the top. */
export function ancestorsOf(id: string, among: readonly P[]): string[] {
  const all = byId(among)
  const out: string[] = []
  for (let p = all.get(id)?.parent; p && all.has(p) && !out.includes(p) && p !== id; p = all.get(p)?.parent) out.push(p)
  return out
}

/** Whether `id` is `ancestor` or somewhere below it. */
export const isWithin = (id: string, ancestor: string, among: readonly P[]) => id === ancestor || ancestorsOf(id, among).includes(ancestor)

/** Why `child` can't go inside `parent` (null when it can): itself, its own subproject, another workspace, gone. */
export function cantNest(child: string, parent: string | null, among: readonly P[]): string | null {
  if (parent === null) return null
  const all = byId(among)
  const c = all.get(child)
  const p = all.get(parent)
  if (!c || !p) return "that project isn't here"
  if (child === parent) return "a project can't go inside itself"
  if (isWithin(parent, child, among)) return `${parent} is inside ${child} already`
  if ((c.workspace ?? "") !== (p.workspace ?? "")) return "projects in different workspaces can't nest"
  return null
}

/** The projects at the top of the list: no parent, or one that isn't among them (archived, or in no list). */
export const topLevel = <T extends P>(among: readonly T[]): T[] => {
  const ids = new Set(among.map((p) => p.id))
  return among.filter((p) => !p.parent || !ids.has(p.parent) || p.parent === p.id)
}

/** Every project below `id` (null: every project), depth first in the order given, each with the names that lead to
 *  it from just below `id` ("Summer", "Summer › 15s"): a parent's session list takes in its subprojects' sessions
 *  under these (Shane 11-15: "show sessions in chains of other sessions/projects so its not NONE"). */
export function chainsBelow<T extends P & { name: string }>(id: string | null, among: readonly T[]): { project: T; chain: string[] }[] {
  const out: { project: T; chain: string[] }[] = []
  const seen = new Set(id ? [id] : [])
  const walk = (kids: T[], chain: string[]) => {
    for (const k of kids) {
      if (seen.has(k.id)) continue
      seen.add(k.id)
      const to = [...chain, k.name]
      out.push({ project: k, chain: to })
      walk(childrenOf(k.id, among), to)
    }
  }
  walk(id ? childrenOf(id, among) : topLevel(among), [])
  return out
}
