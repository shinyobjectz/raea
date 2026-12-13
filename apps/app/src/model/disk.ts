// The workspaces and projects on this computer (raea docs/projects.feature PJ7): every workspace repo under raea.root and its
// projects, as the host lists them (host/projects.ts listWorkspaces), merged into the page's world when it opens, so a
// channel made in an earlier session, or by an agent with `raea project new`, is in the sidebar after a reload.
import { DEFAULT_WORKSPACE } from "./workspace"
import type { Feed, Mark, Project, Workspace } from "./types"

/** A workspace on disk as /host/workspaces gives it: its id and name (its folder is the name's slug), and its projects
 *  (each id the project's folder name, each title its brief.ts title). */
export interface Listed {
  id: string
  name: string
  projects: { id: string; title: string; parent?: string; mark?: Mark }[]
}

// a workspace's folder is its name's slug (engine/cli workspace.rs), so two names with one slug are one workspace
export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

/** What the page doesn't have yet: the workspaces it knows by no name (added to settings' list), and each project it
 *  has no channel of, with an All feed. A workspace is matched by its folder (the default one's too); a project by its
 *  id, so the built-in channels and ones this page made aren't doubled, and a project id two workspaces share is the
 *  first's (the page keys channels by id). */
export function fromDisk(listed: Listed[], have: { projects: Project[]; feeds: Feed[]; workspaces: Workspace[]; libraries: string[] }, active?: string) {
  const named = new Map([DEFAULT_WORKSPACE, ...have.workspaces].map((w) => [slug(w.name), w]))
  const projectIds = new Set(have.projects.map((p) => p.id))
  const feedIds = new Set(have.feeds.map((f) => f.id))
  const workspaces: Workspace[] = []
  const projects: Project[] = []
  const feeds: Feed[] = []
  // every listed project's parent (model/tree.ts), or none: for the projects the page has already as much as new ones
  const parents: Record<string, string | undefined> = {}
  // and every listed project's mark, where its workspace's file keeps one
  const marks: Record<string, Mark> = {}
  // and every listed project's name, where its brief.ts has a title of its own (not its folder's name)
  const titles: Record<string, string> = {}
  for (const l of listed) {
    if (!slug(l.name)) continue
    let w = named.get(slug(l.name))
    if (!w) {
      w = { id: l.id, name: l.name }
      named.set(slug(l.name), w)
      workspaces.push(w)
    }
    // only the open workspace's projects (when it's named): a project's id is its folder's name, unique in its
    // workspace's file but not across workspaces, so the page holds one workspace's at a time
    if (active !== undefined && w.id !== active) continue
    for (const p of l.projects) {
      if (!(p.id in parents)) parents[p.id] = p.parent
      if (p.mark && !(p.id in marks)) marks[p.id] = p.mark
      if (p.title && p.title !== p.id && !(p.id in titles)) titles[p.id] = p.title
      if (projectIds.has(p.id)) continue
      projectIds.add(p.id)
      projects.push({ id: p.id, name: p.title || p.id, libraries: [...have.libraries], ...(p.parent ? { parent: p.parent } : {}), ...(p.mark ? { mark: p.mark } : {}), ...(w.id === DEFAULT_WORKSPACE.id ? {} : { workspace: w.id }) })
      let feed = `f-${p.id}`
      for (let n = 2; feedIds.has(feed); n++) feed = `f-${p.id}-${n}`
      feedIds.add(feed)
      feeds.push({ id: feed, project: p.id, name: "All" })
    }
  }
  return { workspaces, projects, feeds, parents, marks, titles }
}

/** Disk's names onto the projects the page has (brief.ts titles: a rename here, by an agent or on another computer), but
 *  never over a rename the page made that disk doesn't have yet (`renaming`, each project's new name until a listing
 *  reads it back, so a listing read before the write landed doesn't put the old one back). True when anything changed. */
export function applyTitles(projects: Project[], titles: Record<string, string>, renaming: Map<string, string>): boolean {
  let changed = false
  for (const p of projects) {
    const t = titles[p.id]
    if (renaming.has(p.id)) {
      if (t === renaming.get(p.id)) renaming.delete(p.id)
      continue
    }
    if (!t || p.name === t) continue
    p.name = t
    changed = true
  }
  return changed
}

/** Disk's marks onto the projects the page has, where the workspace file keeps one (one it keeps none for keeps the
 *  page's: a built-in project's, or one made here a moment ago). True when anything changed. */
export function applyMarks(projects: Project[], marks: Record<string, Mark>): boolean {
  let changed = false
  for (const p of projects) {
    const m = marks[p.id]
    if (!m || JSON.stringify(p.mark) === JSON.stringify(m)) continue
    p.mark = m
    changed = true
  }
  return changed
}

/** The projects found on disk (`onDisk`) that aren't in the open workspace: they leave the page, with their feeds
 *  and cards, when another workspace opens. Built-in and page-made projects aren't on disk and stay. */
export function outsideWorkspace(projects: readonly Project[], onDisk: ReadonlySet<string>, active: string): string[] {
  return projects.filter((p) => onDisk.has(p.id) && (p.workspace ?? DEFAULT_WORKSPACE.id) !== active).map((p) => p.id)
}

/** Disk's parents onto the projects the page has: set where the workspace file names one, cleared where it names none.
 *  True when anything changed. */
export function applyParents(projects: Project[], parents: Record<string, string | undefined>): boolean {
  let changed = false
  for (const p of projects) {
    if (!(p.id in parents) || p.parent === parents[p.id]) continue
    if (parents[p.id]) p.parent = parents[p.id]
    else delete p.parent
    changed = true
  }
  return changed
}

/** The projects the page found on this computer that a listing of their workspace no longer has: a folder deleted, or moved
 *  out of the workspace. Only ones in `found` (found on disk; never a built-in or one this page made and hasn't
 *  written yet), and only from a workspace the listing read (one it couldn't read keeps its projects). */
export function goneFrom(listed: Listed[], found: ReadonlySet<string>, projects: Project[], workspaces: Workspace[]): string[] {
  const named = new Map([DEFAULT_WORKSPACE, ...workspaces].map((w) => [w.id, slug(w.name)]))
  const read = new Map(listed.filter((l) => slug(l.name)).map((l) => [slug(l.name), new Set(l.projects.map((p) => p.id))]))
  return projects
    .filter((p) => found.has(p.id))
    .filter((p) => {
      const has = read.get(named.get(p.workspace ?? DEFAULT_WORKSPACE.id) ?? "")
      return !!has && !has.has(p.id)
    })
    .map((p) => p.id)
}

/** The workspaces made or found here whose folder a listing of raea.root no longer has (moved out or deleted): each
 *  that has a channel, so had its folder, or came from a listing (its id is the folder's own, ws_…). One made here with
 *  no channel yet has no folder yet (a channel's first write makes it), and isn't gone. The default one never is. */
export function leftDisk(listed: Listed[], made: Workspace[], projects: Project[]): Workspace[] {
  const there = new Set(listed.map((l) => slug(l.name)))
  return made.filter((w) => w.id !== DEFAULT_WORKSPACE.id && !there.has(slug(w.name)) && (w.id.startsWith("ws_") || projects.some((p) => p.workspace === w.id)))
}
