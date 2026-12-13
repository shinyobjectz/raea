// The page's projects and feeds against what's on disk, under random use (Shane 11-13: "multiple projects get
// misaligned or mixed up in the feeds ... could we have ... a new project/feed management manifest or system thats
// unfallible"). Two workspaces share a project's name (Raea's sheet3d and Internal's, as on his Mac), and a seeded run
// of steps (open a workspace, post into any project of any workspace, put a project inside another or back on top,
// save a card the page has) drives the same model functions the store does (store.tsx discover and readKept). After
// every step: the page holds only the open workspace's projects; each card is in its own project's feed and its
// parents' and nowhere else; none on disk is missing; a save goes to the folder the card was read from.
import { describe, expect, it } from "vitest"
import { applyParents, fromDisk, outsideWorkspace, type Listed } from "./disk"
import { HOME, inProject } from "./rules"
import { cantNest, isWithin } from "./tree"
import type { Feed, Item, Project, Workspace } from "./types"
import { DEFAULT_WORKSPACE } from "./workspace"

interface DiskProject { parent?: string; items: string[] }
interface DiskWorkspace { id: string; name: string; projects: Map<string, DiskProject> }

/** what's on disk to start: Internal (the default workspace) and Raea, both with a sheet3d */
function disk(): DiskWorkspace[] {
  const ws = (id: string, name: string, ids: string[]) => ({ id, name, projects: new Map(ids.map((p) => [p, { items: [] as string[] }])) })
  return [ws("ws_int", DEFAULT_WORKSPACE.name, ["sheet3d", "app", "p-ides"]), ws("ws_1a2b3c4d", "Raea", ["fingerprint", "sheet3d", "sticky-feet", "stay"])]
}

/** the page's side: the store's world and items, run as store.tsx runs them */
class Page {
  projects: Project[] = []
  feeds: Feed[] = []
  items: Item[] = []
  onDisk = new Set<string>()
  done = new Set<string>()
  active = DEFAULT_WORKSPACE.id
  readonly d: DiskWorkspace[]
  readonly made: Workspace[]
  constructor(d: DiskWorkspace[], made: Workspace[]) {
    this.d = d
    this.made = made
  }
  nameOf(project: string) {
    const id = this.projects.find((p) => p.id === project)?.workspace ?? DEFAULT_WORKSPACE.id
    return [DEFAULT_WORKSPACE, ...this.made].find((w) => w.id === id)!.name
  }
  /** store.tsx discover(), then read() of every project not read yet */
  discover() {
    const away = new Set(outsideWorkspace(this.projects, this.onDisk, this.active))
    for (const id of away) this.done.delete(id)
    this.projects = this.projects.filter((p) => !away.has(p.id))
    this.feeds = this.feeds.filter((f) => !away.has(f.project))
    this.items = this.items.filter((i) => !away.has(i.project))
    const listed: Listed[] = this.d.map((w) => ({ id: w.id, name: w.name, projects: [...w.projects].map(([id, p]) => ({ id, title: id, ...(p.parent ? { parent: p.parent } : {}) })) }))
    const found = fromDisk(listed, { projects: this.projects, feeds: this.feeds, workspaces: this.made, libraries: [] }, this.active)
    applyParents(this.projects, found.parents)
    for (const l of listed) for (const p of l.projects) this.onDisk.add(p.id)
    this.projects.push(...found.projects)
    this.feeds.push(...found.feeds)
    for (const p of this.projects) {
      if (this.done.has(p.id)) continue
      this.done.add(p.id)
      // host/server.ts feed-items list: each item stamped with the project and workspace it was read from
      const workspace = this.nameOf(p.id)
      const ids = this.d.find((w) => w.name === workspace)?.projects.get(p.id)?.items ?? []
      const saved = ids.map((id) => ({ id, type: "look", title: id, project: p.id, workspace, status: "posted", about: [], notes: [], media: [], component: { template: "review" }, connection: "c", when: "2026-11-13T00:00:00Z" }) as Item)
      const have = new Set(saved.map((i) => i.id))
      this.items = [...saved, ...this.items.filter((i) => !have.has(i.id))]
    }
  }
  /** store.tsx keep(): the card saved back, through host/server.ts's save (projects.ts: never makes a project) */
  save(item: Item) {
    const workspace = item.workspace ?? this.nameOf(item.project)
    const p = this.d.find((w) => w.name === workspace)?.projects.get(item.project)
    if (!p) throw new Error(`${workspace} has no project ${item.project}`)
    if (!p.items.includes(item.id)) p.items.push(item.id)
  }
}

/** a small seeded generator, so a failing run can be run again by its seed */
function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

function check(page: Page, step: string) {
  const name = [DEFAULT_WORKSPACE, ...page.made].find((w) => w.id === page.active)!.name
  const here = page.d.find((w) => w.name === name)!
  const parentsOnDisk = [...here.projects].map(([id, p]) => ({ id, parent: p.parent }))
  // only the open workspace's projects
  for (const p of page.projects) expect(p.workspace ?? DEFAULT_WORKSPACE.id, `${step}: ${p.id} is another workspace's`).toBe(page.active)
  expect(new Set(page.projects.map((p) => p.id)), step).toEqual(new Set(here.projects.keys()))
  // each card is the open workspace's, in the folder it says
  for (const i of page.items) {
    expect(i.workspace, `${step}: ${i.id}`).toBe(name)
    expect(here.projects.get(i.project)?.items, `${step}: ${i.id} isn't in ${name}/${i.project}`).toContain(i.id)
  }
  // each feed shows its project's cards and its subprojects', exactly; none on disk is missing
  for (const f of page.feeds) {
    const shown = page.items.filter((i) => inProject(f, i, page.projects)).map((i) => i.id).sort()
    const want = [...here.projects].filter(([id]) => isWithin(id, f.project, parentsOnDisk)).flatMap(([, p]) => p.items).sort()
    expect(shown, `${step}: feed ${f.id}`).toEqual(want)
  }
  expect(page.feeds.map((f) => f.project).sort(), step).toEqual([...here.projects.keys()].sort())
}

describe("projects and feeds under random use, two workspaces sharing a project's name", () => {
  for (let seed = 1; seed <= 200; seed++)
    it(`holds every invariant (seed ${seed})`, () => {
      const r = rng(seed)
      const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
      const d = disk()
      const page = new Page(d, [{ id: "ws_1a2b3c4d", name: "Raea" }])
      let n = 0
      page.discover()
      check(page, "open")
      for (let k = 0; k < 40; k++) {
        const op = pick(["open", "post", "nest", "unnest", "save", "discover"] as const)
        const w = pick(d)
        const ids = [...w.projects.keys()]
        if (op === "open") page.active = w.name === "Raea" ? "ws_1a2b3c4d" : DEFAULT_WORKSPACE.id
        else if (op === "post") {
          // raea show writes into the folder, and the page reads again the project its link names, by id alone
          // (App.tsx followLink -> store.tsx pullItems): the open workspace's project of that name, if it has one
          const id = pick(ids)
          w.projects.get(id)!.items.push(`i-${seed}-${n++}`)
          page.done.delete(id)
        }
        else if (op === "nest" || op === "unnest") {
          // host/projects.ts setParent: refused for a loop or itself, as there
          const child = pick(ids)
          const parent = op === "nest" ? pick(ids) : null
          const among = [...w.projects].map(([id, p]) => ({ id, parent: p.parent }))
          if (!cantNest(child, parent, among)) w.projects.get(child)!.parent = parent ?? undefined
        } else if (op === "save" && page.items.length) page.save({ ...pick(page.items), status: "seen" })
        page.discover()
        check(page, `seed ${seed} step ${k} (${op} in ${w.name})`)
      }
      // a page-wide feed (the Inbox) is the open workspace's cards, all of them
      const inbox = page.items.filter((i) => inProject({ id: "f-home", project: HOME, name: "Inbox" }, i, page.projects))
      expect(inbox.length).toBe(page.items.length)
    })
})
