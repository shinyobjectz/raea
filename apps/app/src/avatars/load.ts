// The collection files this computer has (host/avatars.ts): ~/.raea/avatars, the workspace's avatars/ folder and each
// approved, enabled plugin's raea.app.avatars, each read as a collection (format.ts). Read when the app opens, when the
// workspace changes, when a plugin is added or removed, and when Settings → Agents asks again. On the web, with no
// host, raea's own are all there are.
import { readCollection } from "./format"
import type { Collection, Problem, Source } from "./sdk"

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
