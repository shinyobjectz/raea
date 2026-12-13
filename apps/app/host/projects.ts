// A channel's folder (raea docs/projects.feature PJ3): a project in its workspace's repo under raea.root, made with
// `raea project new` the first time it's asked for, inline or as a submodule by the workspace's layout. Chat's session
// (the Director, src/chat/director.ts chatProject: ws-<workspace id>) works in the workspace root, outside every project.
import { execFile } from "node:child_process"
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { keptStore, keptWhile, stampOf } from "./kept.ts"
import path from "node:path"
import { inTurn, localName, raea, root, slug, workspaceDir } from "./workspace.ts"
import type { Mark } from "../src/model/types.ts"

export interface WorkspaceShow {
  path: string
  id: string
  name: string
  layout: string
  projects: { name: string; path: string; storage: string; id: string }[]
}

/** The workspace as .raea/workspace has it: its id, name, layout and projects (`raea workspace --json`). */
export const show = (dir: string): Promise<WorkspaceShow> =>
  // asked of raea once for as long as the workspace's own file (and its submodules' list) stand as they were
  keptWhile(shown, dir, () => [".raea/workspace", ".gitmodules"].map((f) => stampOf(path.join(dir, f))).join(), async () => JSON.parse(await raea(["workspace", "--json"], dir)) as WorkspaceShow)
const shown = keptStore<WorkspaceShow>()

const found = new Map<string, Promise<string>>()

/** The project folders found in a workspace by its name forgotten (it was renamed or deleted: workspace-edit.ts). */
export function forgetWorkspace(name: string) {
  for (const key of [...found.keys()]) if (key.startsWith(`${name}\0`)) found.delete(key)
}

/** The project's folder in the named workspace, made the first time it's asked for (once, however many ask at once). */
export function projectDir(workspace: string | undefined, project: string): Promise<string> {
  if (!workspace?.trim()) return Promise.reject(new Error(`which workspace ${project} is in: its name`))
  if (!/^[\w-]+$/.test(project)) return Promise.reject(new Error(`not a project id: ${project}`))
  const key = `${workspace}\0${project}`
  let dir = found.get(key)
  if (!dir) {
    dir = find(workspace, project)
    // a refusal isn't remembered: the next ask tries again
    dir.catch(() => found.delete(key))
    found.set(key, dir)
  }
  return dir
}

/** Whether a missing project of this id may be made where it's asked for: only an id the page mints for a project it
 *  just made (store.tsx addProject: p-new-<time>), which can't name anything that already exists, and Internal's "app"
 *  (piecesDir's fallback). Any other id names a project that exists somewhere: a request that doesn't find it in the
 *  workspace it names has the wrong workspace, and making it there split projects in two (11-13: Raea got its own
 *  sheet3d, and the cards saved into it, while the real one was in Internal). */
export const mintable = (workspace: string, project: string) => /^p-new-[a-z0-9]+$/.test(project) || (slug(workspace) === "internal" && (project === "app" || BUILT_IN.has(project)))

/** the page's built-in channels (src/model/fixtures.json's projects, in the default workspace, Internal): each is made
 *  there the first time it's used, as a new person's starter channels are (tools/raea-app/check.sh's agent works in
 *  p-pong). projects.test.ts holds this to the fixtures. */
export const BUILT_IN = new Set(["p-ides", "p-pong", "p-reel", "p-tutorial"])

async function find(workspace: string, project: string): Promise<string> {
  const ws = await workspaceDir(workspace)
  if (project.startsWith("ws-")) return ws
  const listed = (s: WorkspaceShow) => s.projects.find((p) => p.name === project)
  const p = await inTurn(ws, async () => {
    const had = listed(await show(ws))
    if (had || !mintable(workspace, project)) return had
    await raea(["project", "new", project], ws)
    return listed(await show(ws))
  })
  if (!p) throw new Error(`${workspace} has no project ${project}`)
  return path.join(ws, p.path)
}

/** The project's folder if this computer has it, else null; never makes one (Settings' backup: one made elsewhere has none here). */
export async function existingProjectDir(workspace: string | undefined, project: string): Promise<string | null> {
  if (!slug(workspace ?? "") || !/^[\w-]+$/.test(project)) return null
  const ws = path.join(await root(), slug(workspace!))
  if (!existsSync(path.join(ws, ".raea/workspace"))) return null
  if (project.startsWith("ws-")) return ws
  const p = (await show(ws)).projects.find((p) => p.name === project)
  return p ? path.join(ws, p.path) : null
}

/** Where a channel's pieces go when only its id is known (the compose route): the project of that name in whichever
 *  workspace under raea.root has it. None has it: the fixtures' project "app" in Internal where the page has the
 *  fixtures (a dev server), else an error; a shipped app makes no workspace the person didn't set up (Shane 11-14). */
export async function piecesDir(project: string): Promise<string> {
  const base = await root()
  if (/^[\w-]+$/.test(project) && existsSync(base))
    for (const w of readdirSync(base)) {
      const ws = path.join(base, w)
      if (!existsSync(path.join(ws, ".raea/workspace"))) continue
      const p = (await show(ws)).projects.find((x) => x.name === project)
      if (p) return path.join(ws, p.path)
    }
  if (process.env.RAEA_FIXTURES === "1") return projectDir("Internal", "app")
  throw Object.assign(new Error(`no workspace in ${base} has a project ${project}: set one up first (raea workspace init NAME)`), { status: 404 })
}

/** brief.ts's title line: `title: "…"` (or '…'), a line of its own */
const TITLE = /^(\s*)title:\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/m

/** A project's title as its brief.ts has it (`title: "…"`, a line of its own), else null. */
export function titleOf(dir: string): string | null {
  let src: string
  try {
    src = readFileSync(path.join(dir, "brief.ts"), "utf8")
  } catch {
    return null
  }
  const m = TITLE.exec(src)
  if (!m) return null
  try {
    const t = m[2].startsWith('"') ? (JSON.parse(m[2]) as string) : m[2].slice(1, -1).replace(/\\(.)/g, "$1")
    return t.trim() || null
  } catch {
    return null
  }
}

/** Gives a project its channel's name: `raea project new` titles brief.ts with the folder's name (the channel's id),
 *  and the name the person typed would otherwise last only as long as the page. A title already changed is kept. */
export function nameProject(dir: string, project: string, name: string): boolean {
  const file = path.join(dir, "brief.ts")
  if (!name.trim() || name === project || !existsSync(file)) return false
  const src = readFileSync(file, "utf8")
  const made = `title: ${JSON.stringify(project)}`
  if (!src.includes(made)) return false
  writeFileSync(file, src.replace(made, `title: ${JSON.stringify(name.trim())}`))
  return true
}

/** brief.ts given `title` on its title line, whatever that held (or the line added first in `brief({`, where it has
 *  none). True when brief.ts reads back as `title`; false with no brief.ts. Written whole, never half (an agent or raea
 *  may be reading it). */
export function retitle(dir: string, title: string): boolean {
  const file = path.join(dir, "brief.ts")
  if (!existsSync(file)) return false
  const src = readFileSync(file, "utf8")
  const line = `title: ${JSON.stringify(title)}`
  const next = TITLE.test(src) ? src.replace(TITLE, (_, pad: string) => `${pad}${line}`) : src.replace(/brief\(\{[ \t]*\n?/, (m) => `${m.trimEnd()}\n  ${line},\n`)
  if (next !== src) {
    const part = `${file}.${process.pid}.part`
    writeFileSync(part, next)
    renameSync(part, file)
  }
  return titleOf(dir) === title
}

/** POST /host/project-title {workspace, project, name}: a project renamed in the app, into its brief.ts title, which
 *  the sidebar reads back on every reload (listWorkspaces). Before, the new name lasted as long as the page: the app
 *  started again, or the workspace opened again, and the old one was back (Shane 11-16: "project renames dont stick"). */
export async function setTitle(b: { workspace?: unknown; project?: unknown; name?: unknown }): Promise<{ project: string; title: string; kept: boolean }> {
  const project = String(b.project ?? "")
  if (!/^[\w-]+$/.test(project)) throw new Error("project is a project id")
  const title = String(b.name ?? "").trim()
  if (!title || title.includes("\n")) throw new Error("a name is a line of text")
  // a project the page has but this computer hasn't yet is made first, as every other first use makes it (projectDir)
  const dir = await projectDir(String(b.workspace ?? ""), project)
  return { project, title, kept: retitle(dir, title) }
}

/** A workspace on this computer as the app lists it: its name (the folder is its slug) and its projects, each a channel. */
export interface Listed {
  id: string
  name: string
  projects: { id: string; title: string; parent?: string; mark?: Mark }[]
}

/** Every workspace under raea.root and its projects, for the app's sidebar when a page opens (raea docs/projects.feature
 *  PJ7): what's on disk, not only what this page made. A folder raea can't read is left out, not an error. */
export async function listWorkspaces(): Promise<Listed[]> {
  const base = await root()
  if (!existsSync(base)) return []
  const dirs = readdirSync(base)
    .sort()
    .map((w) => path.join(base, w))
    .filter((ws) => existsSync(path.join(ws, ".raea/workspace")))
  const shown = await Promise.all(
    dirs.map((ws) =>
      Promise.all([show(ws), parentsIn(ws), localName(ws), marksIn(ws)]).then(
        ([s, parents, local, marks]) => {
          const listed: Listed = {
            id: s.id,
            // a shared workspace cloned here goes by the name it was given on this computer (clone.ts), never the owner's
            name: local ?? s.name,
            projects: s.projects.filter((p) => /^[\w-]+$/.test(p.name)).map((p) => ({ id: p.name, title: titleOf(path.join(ws, p.path)) ?? p.name, ...(parents[p.name] ? { parent: parents[p.name] } : {}), ...(marks[p.name] ? { mark: marks[p.name] } : {}) })),
          }
          lastGood.set(ws, listed)
          return listed
        },
        // a read that fails (raea busy or killed, a file mid-write) answers as the last one that read whole: left out,
        // the page took the workspace for gone from this computer, and its projects and their cards left with it
        () => lastGood.get(ws) ?? null,
      ),
    ),
  )
  return shown.filter((x): x is Listed => x !== null)
}
/** Each workspace folder's last listing that read whole. */
const lastGood = new Map<string, Listed>()

/** The git repo a folder is in: the workspace's for an inline project, the project's own for a submodule. */
export const repoOf = (dir: string): Promise<string> =>
  new Promise((ok, fail) => execFile("git", ["rev-parse", "--show-toplevel"], { cwd: dir }, (e, out) => (e ? fail(new Error(`${dir} is in no repository`)) : ok(out.trim()))))

// Projects inside projects (src/model/tree.ts; Shane 11-09: "composable projects within projects... a taxonomy
// thing"): a project's parent is project.<name>.parent in the workspace's .raea/workspace, a key raea's own writes keep
// (engine/cli workspace.rs sets keys one at a time with git config -f). Nothing moves on disk.
const wsFile = (ws: string) => path.join(ws, ".raea/workspace")
const gitConfig = (args: string[]): Promise<string> =>
  new Promise((ok, fail) => execFile("git", ["config", ...args], (e, out) => (e && (e as { code?: number }).code !== 1 ? fail(e) : ok(e ? "" : out))))

/** Each project's parent in a workspace folder, by project name. */
export async function parentsIn(ws: string): Promise<Record<string, string>> {
  if (!existsSync(wsFile(ws))) return {}
  const out = await gitConfig(["-f", wsFile(ws), "--get-regexp", "^project\\..*\\.parent$"]).catch(() => "")
  const parents: Record<string, string> = {}
  for (const line of out.split("\n")) {
    const m = /^project\.([\w-]+)\.parent (\S+)$/.exec(line.trim())
    if (m) parents[m[1]] = m[2]
  }
  return parents
}

// A project's mark (its emoji or icon on a hue, model/types.ts Mark), drawn in the rail: project.<name>.mark in the
// workspace's .raea/workspace as JSON, so it's the project's wherever the workspace is opened, not one page's.
const isMark = (m: unknown): m is Mark => {
  if (!m || typeof m !== "object") return false
  const x = m as Record<string, unknown>
  return typeof x.hue === "number" && ["emoji", "icon", "svg"].every((k) => x[k] === undefined || typeof x[k] === "string") && (x.tint === undefined || typeof x.tint === "boolean" || (typeof x.tint === "string" && /^#[0-9a-f]{6}$/i.test(x.tint)))
}

/** Each project's mark in a workspace folder, by project name. */
export async function marksIn(ws: string): Promise<Record<string, Mark>> {
  if (!existsSync(wsFile(ws))) return {}
  // -z: a mark's svg may hold anything, so entries end with NUL and a key ends at the first newline
  const out = await gitConfig(["-f", wsFile(ws), "-z", "--get-regexp", "^project\\..*\\.mark$"]).catch(() => "")
  const marks: Record<string, Mark> = {}
  for (const entry of out.split("\0")) {
    const nl = entry.indexOf("\n")
    const m = /^project\.([\w-]+)\.mark$/.exec(nl < 0 ? entry : entry.slice(0, nl))
    if (!m || nl < 0) continue
    try {
      const mark = JSON.parse(entry.slice(nl + 1)) as unknown
      if (isMark(mark)) marks[m[1]] = mark
    } catch {
      // a hand-edited value that isn't JSON: no mark, its name's first letter
    }
  }
  return marks
}

/** POST /host/project-mark {workspace, project, mark}: keeps the project's mark, or clears it with mark null. */
export async function setMark(b: { workspace?: unknown; project?: unknown; mark?: unknown }): Promise<{ project: string; mark: Mark | null }> {
  const project = String(b.project ?? "")
  if (!/^[\w-]+$/.test(project)) throw new Error("project is a project id")
  const mark = b.mark === null || b.mark === undefined ? null : b.mark
  if (mark !== null && !isMark(mark)) throw new Error("a mark is {hue, emoji?, icon?, svg?}")
  // a project the page has but this computer hasn't yet is made first, as every other first use makes it (projectDir)
  await projectDir(String(b.workspace ?? ""), project)
  const ws = await workspaceDir(String(b.workspace ?? ""))
  return inTurn(ws, async () => {
    if (mark === null) await gitConfig(["-f", wsFile(ws), "--unset-all", `project.${project}.mark`]).catch(() => "")
    else await gitConfig(["-f", wsFile(ws), `project.${project}.mark`, JSON.stringify({ hue: mark.hue, ...(mark.emoji ? { emoji: mark.emoji } : {}), ...(mark.icon ? { icon: mark.icon } : {}), ...(mark.svg ? { svg: mark.svg } : {}), ...(mark.tint ? { tint: typeof mark.tint === "string" ? mark.tint : true } : {}) })])
    return { project, mark }
  })
}

/** The projects a repo holds, each by its name (the channel's id) and title: what an invite to any one of them gives
 *  (0.1.4 review B8). A workspace's repo holds every project stored in it (inline), and any added later; a submodule
 *  is a repo of its own and isn't in it. A project's own repo (a submodule's) holds that project. */
export async function projectsInRepo(top: string): Promise<{ id: string; title: string }[]> {
  if (!existsSync(wsFile(top))) {
    const own = path.join(top, ".raea/project")
    if (!existsSync(own)) return []
    const name = (await gitConfig(["-f", own, "--get", "project.name"]).catch(() => "")).trim() || path.basename(top)
    return [{ id: name, title: titleOf(top) ?? name }]
  }
  const out = await gitConfig(["-f", wsFile(top), "--get-regexp", "^project\\..*\\.(path|storage)$"]).catch(() => "")
  const found = new Map<string, { path?: string; storage?: string }>()
  for (const line of out.split("\n")) {
    const m = /^project\.([\w-]+)\.(path|storage) (.+)$/.exec(line.trim())
    if (m) found.set(m[1], { ...found.get(m[1]), [m[2]]: m[3] })
  }
  return [...found]
    .filter(([, p]) => p.path && p.storage !== "submodule")
    .map(([id, p]) => ({ id, title: titleOf(path.join(top, p.path!)) ?? id }))
    .sort((a, b) => a.title.localeCompare(b.title))
}

/** POST /host/project-parent {workspace, project, parent}: puts the project inside parent (its id), or on top with
 *  parent null. Refused for a loop, itself, or a project the workspace hasn't. */
export async function setParent(b: { workspace?: unknown; project?: unknown; parent?: unknown }): Promise<{ project: string; parent: string | null }> {
  const project = String(b.project ?? "")
  const parent = b.parent === null || b.parent === undefined || b.parent === "" ? null : String(b.parent)
  if (!/^[\w-]+$/.test(project) || (parent !== null && !/^[\w-]+$/.test(parent))) throw new Error("project and parent are project ids")
  // a project the page has but this computer hasn't yet is made first, as every other first use makes it (projectDir)
  await projectDir(String(b.workspace ?? ""), project)
  if (parent !== null) await projectDir(String(b.workspace ?? ""), parent)
  const ws = await workspaceDir(String(b.workspace ?? ""))
  return inTurn(ws, async () => {
    const names = new Set((await show(ws)).projects.map((p) => p.name))
    if (!names.has(project)) throw new Error(`${project} isn't a project in this workspace`)
    if (parent !== null && !names.has(parent)) throw new Error(`${parent} isn't a project in this workspace`)
    const parents = await parentsIn(ws)
    const { cantNest } = await import("../src/model/tree.ts")
    const why = cantNest(project, parent, [...names].map((id) => ({ id, parent: parents[id] })))
    if (why) throw new Error(why)
    if (parent === null) await gitConfig(["-f", wsFile(ws), "--unset-all", `project.${project}.parent`]).catch(() => "")
    else await gitConfig(["-f", wsFile(ws), `project.${project}.parent`, parent])
    return { project, parent }
  })
}
