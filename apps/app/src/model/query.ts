import { aboutKey, authorOf } from "./rules"
import type { Item, Library, MediaKind, World } from "./types"

/** A search: free words plus facets ("type:watch", "status:posted,seen"). One language for feeds and libraries;
 *  each scope reads the facets it knows and matches words against what a person would call the thing. */
export interface Query {
  words: string[]
  facets: Record<string, string[]>
}

export const EMPTY_QUERY: Query = { words: [], facets: {} }

const FACET = /^([a-z]+):(.+)$/

export function parseQuery(text: string): Query {
  const q: Query = { words: [], facets: {} }
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    const m = FACET.exec(token.toLowerCase())
    if (m) q.facets[m[1]] = [...(q.facets[m[1]] ?? []), ...m[2].split(",").filter(Boolean)]
    else q.words.push(token.toLowerCase())
  }
  return q
}

export function formatQuery(q: Query): string {
  return [...Object.entries(q.facets).filter(([, v]) => v.length).map(([k, v]) => `${k}:${v.join(",")}`), ...q.words].join(" ")
}

export const isEmpty = (q: Query) => q.words.length === 0 && Object.values(q.facets).every((v) => v.length === 0)

/** Add or remove one facet value. */
export function toggleFacet(q: Query, key: string, value: string): Query {
  const cur = q.facets[key] ?? []
  const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]
  return { ...q, facets: { ...q.facets, [key]: next } }
}

const has = (hay: string, words: string[]) => words.every((w) => hay.includes(w))
const facetOk = (want: string[] | undefined, ...actual: string[]) => !want?.length || want.some((w) => actual.some((a) => a.includes(w)))

/** Feed items: words match the title, what it's about, the agent, the type, notes and file names. Facets: type,
 *  status, agent, about, channel (project ids, exact), has:notes, is:pinned. */
export function matchItem(item: Item, q: Query, world: World, pinned: (item: Item) => boolean): boolean {
  const agent = authorOf(item, world)
  const f = q.facets
  if (!facetOk(f.type, item.type)) return false
  if (!facetOk(f.status, item.status)) return false
  if (f.channel?.length && !f.channel.includes(item.project)) return false
  if (!facetOk(f.agent, agent?.name.toLowerCase() ?? "", agent?.id ?? "")) return false
  if (!facetOk(f.about, ...item.about.map((a) => aboutKey(a).toLowerCase()))) return false
  if (f.has?.includes("notes") && item.notes.length === 0) return false
  if (f.is?.includes("pinned") && !pinned(item)) return false
  const hay = [item.title, item.type, item.status, agent?.name, ...item.about.map(aboutKey), ...item.notes.map((n) => n.text), ...item.media.map((m) => m.path)]
    .join(" ")
    .toLowerCase()
  return has(hay, q.words)
}

export interface LibraryFile {
  path: string
  kind: MediaKind
  bytes: number
}

/** Library files: words match the file name and the titles of items that use it. Facets: kind, used:yes|no. */
export function matchFile(file: LibraryFile, library: Library, q: Query, usedBy: Item[]): boolean {
  const f = q.facets
  if (!facetOk(f.kind, file.kind)) return false
  if (f.used?.length && !f.used.includes(usedBy.length ? "yes" : "no")) return false
  return has([file.path, file.kind, library.name, ...usedBy.map((i) => i.title)].join(" ").toLowerCase(), q.words)
}
