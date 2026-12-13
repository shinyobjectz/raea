// The collection files this computer has (host/avatars.ts): ~/.raea/avatars, the workspace's avatars/ folder and each
// approved, enabled plugin's raea.app.avatars, each read as a collection (format.ts). Read when the app opens, when the
// workspace changes, when a plugin is added or removed, and when Settings → Agents asks again. On the web, with no
// host, raea's own are all there are.
import { readCollection } from "./format"
import { setCollections, type Collection, type Problem, type Source } from "./sdk"

export interface AvatarFile {
  source: Exclude<Source, { kind: "raea" }>
  json?: unknown
  error?: string
}

/** Every file read into collections and problems (pure: load() and the tests use it). */
export function collect(files: AvatarFile[]): { collections: Collection[]; problems: Problem[] } {
  const collections: Collection[] = []
  const problems: Problem[] = []
  for (const f of files) {
    if (f.error !== undefined) {
      problems.push({ source: f.source, message: f.error })
      continue
    }
    const r = readCollection(f.json, f.source)
    if (r.collection) collections.push(r.collection)
    problems.push(...r.problems.map((message) => ({ source: f.source, message })))
  }
  return { collections, problems }
}

let asked = 0
/** Reads them again; a later ask wins over one still answering. */
export async function loadAvatars(workspace: string): Promise<void> {
  const mine = ++asked
  const files = await fetch("/host/avatars", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "ls", workspace }) })
    .then((r) => (r.ok ? (r.json() as Promise<{ files: AvatarFile[] }>) : { files: [] }))
    .catch(() => ({ files: [] as AvatarFile[] }))
  if (mine !== asked) return
  const { collections, problems } = collect(files.files)
  setCollections(collections, problems)
}

/** Where this computer's own collection files go, made if it isn't there yet. */
export const avatarsFolder = () =>
  fetch("/host/avatars", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "folder" }) }).then((r) => (r.ok ? (r.json() as Promise<{ dir: string }>) : Promise.reject(new Error("no host"))))
