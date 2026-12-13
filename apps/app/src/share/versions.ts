import type { Link } from "./api"

// Which item each of a review link's versions is, as shared from this computer (link id -> version -> item id), so a
// reviewer's comment on v1 lands on v1's item and "Done in v2" names the version the fix went out in (sync.ts). Kept
// in localStorage beside the items it names; a link shared elsewhere falls back to the version chain (sync.ts itemFor).

const KEY = "raea.review-versions"

export type Versions = Record<string, Record<string, string>>

export function loadVersions(): Versions {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Versions) : {}
  } catch {
    return {}
  }
}

/** Records that this item is the link's newest version (the Share panel and the agents' share_link call it). */
export function rememberVersion(link: Pick<Link, "id" | "version">, itemId: string) {
  if (!link.version) return
  const v = loadVersions()
  v[link.id] = { ...v[link.id], [link.version.n]: itemId }
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    // no storage: a later version's comments land on the chain's newest item instead
  }
}

/** The link's version an item went on as, if it did. */
export function versionOf(linkId: string, itemId: string, versions: Versions): number | undefined {
  const hit = Object.entries(versions[linkId] ?? {}).find(([, id]) => id === itemId)
  return hit ? Number(hit[0]) : undefined
}
