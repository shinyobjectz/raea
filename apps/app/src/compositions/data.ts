// A project's compositions and components as the host reads them from its folder (host/compositions.ts), shared by the
// Compositions table and the editors. Read when a page opens and again every few seconds while the window is in view,
// so an agent's new version shows up without a refresh. Plus where each one opens: its editor's hash route.
import { useCallback, useEffect, useMemo, useState } from "react"
import { world } from "@/model/data"
import type { Item, WatchItem } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"
import { useStore } from "@/store"

/** What raea's scan says about a file (raea docs/projects.feature PJ8): not connected (warn), or worth knowing (info). */
export interface Lint {
  file: string
  line: number
  rule: string
  level: "warn" | "info"
  says: string
  fix: string
  fixable: boolean
}
export interface Version {
  path: string
  version: number
  modified: string
  /** its newest render on this machine, under /media */
  render?: { media: string; at: string }
}
export interface Composition {
  id: string
  name: string
  folder: string
  /** newest first */
  versions: Version[]
  size?: [number, number]
  fps?: number
  seconds?: number
  media: string[]
  components: string[]
  lint?: Lint[]
}
export interface Component {
  id: string
  name: string
  path: string
  modified: string
  usedBy: string[]
  /** the components that import it (host/compositions.ts) */
  within?: string[]
  lint?: Lint[]
}
export interface Read {
  /** the project's folder on this computer, when it has one */
  dir: string | null
  compositions: Composition[]
  components: Component[]
  /** findings about no row: the folder and its .ts files */
  lint?: Lint[]
}

/** The editor routes: #/compositions/<project>/<id> and #/compositions/<project>/component/<id>; a composition kept in
 *  another raea project's folder (a feed item's source) adds /in/<that folder>, and one opened on a version other than
 *  the newest /v/<n>. */
export const compositionHash = (project: string, id: string, root?: string, version?: number) =>
  `#/compositions/${project}/${encodeURIComponent(id)}${root ? `/in/${encodeURIComponent(root)}` : ""}${version ? `/v/${version}` : ""}`
export const componentHash = (project: string, id: string) => `#/compositions/${project}/component/${encodeURIComponent(id)}`

const sourceOf = (i: Item) => ("source" in i && typeof i.source === "string" ? i.source : "")

/** The feed's renders of a composition: work made from one of its files, or about it by name. Newest first. */
export function rendersOf(c: Composition, items: Item[]): Item[] {
  const files = c.versions.map((v) => v.path)
  return items
    .filter((i) => {
      const src = sourceOf(i)
      return (src && files.some((f) => src === f || src.endsWith(`/${f}`))) || (!c.folder && c.versions.length === 0 && i.about.some((a) => a.composition === c.name))
    })
    .sort((a, b) => b.when.localeCompare(a.when))
}

/** The renders of one version file. */
export const rendersOfFile = (file: string, items: Item[]) =>
  items.filter((i) => {
    const src = sourceOf(i)
    return src === file || src.endsWith(`/${file}`)
  })

/** The project's compositions and components, kept current. With no folder here, the compositions its feed's work
 *  names, so the page still says what the project is made of. */
/** Each project's folder as last read, so a page opening on it (a component, a composition) starts from it at once
 *  and reads it again behind: opening a component waited on this read before it could ask for its props or its view. */
const lastRead = new Map<string, Read>()

export function useCompositions(project: string, root?: string) {
  const { items } = useStore()
  const at = `${project}\n${root ?? ""}`
  const [read, setRead] = useState<Read | null>(() => lastRead.get(at) ?? null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    fetch("/host/compositions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, root }) })
      .then((r) => (r.ok ? (r.json() as Promise<Read>) : r.text().then((t) => Promise.reject(new Error(t || `the host answered ${r.status}`)))))
      .then(
        (r) => (lastRead.set(at, r), setError(null), setRead(r)),
        // a failed re-read keeps what's shown; only a first read with nothing yet says why
        (e: Error) => (setError(e.message), setRead((was) => was ?? { dir: null, compositions: [], components: [], lint: [] })),
      )
  }, [project, root, at])
  // another project opened in the same page: its own last read, not the one before
  useEffect(() => setRead(lastRead.get(at) ?? null), [at])
  useEffect(() => {
    load()
    const again = () => document.visibilityState === "visible" && load()
    const t = setInterval(again, 4000)
    document.addEventListener("visibilitychange", again)
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", again))
  }, [load])
  const mine = useMemo(() => items.filter((i) => i.project === project), [items, project])
  const compositions = useMemo<Composition[]>(() => {
    if (!read) return []
    if (read.compositions.length) return read.compositions
    const names = [...new Set(mine.flatMap((i) => i.about.map((a) => a.composition)))]
    return names.map((name) => ({ id: name, name, folder: "", versions: [], media: [], components: [] }))
  }, [read, mine])
  return { read, error, compositions, components: read?.components ?? [], mine, reload: load, project: world.projects.find((p) => p.id === project) }
}

/** What the editor plays and edits for one version: the feed's render of that file when there is one (so an edit
 *  replaces it there), else the host's render of it, as a watch item of its own that only the editor holds. */
export function editable(c: Composition, v: Version, dir: string | null, mine: Item[], project: string): WatchItem | undefined {
  const posted = rendersOfFile(v.path, mine)
    .filter((i): i is WatchItem => i.type === "watch" && i.media.some((m) => m.kind === "video"))
    .sort((a, b) => b.when.localeCompare(a.when))[0]
  if (posted) return posted
  if (!v.render || !dir) return undefined
  return {
    id: `composition:${project}:${v.path}`,
    type: "watch",
    title: c.name,
    project,
    status: "posted",
    about: [{ composition: c.name, sequence: `v${v.version}` }],
    when: v.render.at,
    notes: [],
    media: [{ kind: "video", path: v.render.media, library: "renders", storage: "local", raeaMade: true }],
    component: { template: "review" },
    connection: "",
    duration: c.seconds ?? 0,
    source: `${dir}/${v.path}`,
  }
}
