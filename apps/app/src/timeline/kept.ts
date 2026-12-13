// A file of a project's that the player reads once and keeps for the page's life: a clip's steadying moves (TL7k), its
// mattes' index (TL7l). Each is read the first time a timeline names it; the hook's map fills as they come.
import { useEffect, useState } from "react"
import { fileUrl } from "./sounds"

// what was read (null where it couldn't be), and the read while it is under way
const kept = new Map<string, { got?: unknown; reading: Promise<void> }>()

/** Each of `paths` (JSON files of the project's) read once, those `ok` takes in the map. */
export function useKept<T>(project: string | undefined, paths: string[], ok: (x: unknown) => x is T): Map<string, T> {
  const [, bump] = useState(0)
  const key = [...new Set(paths)].join("\n")
  useEffect(() => {
    if (!project || !key) return
    let live = true
    for (const p of key.split("\n")) {
      const id = `${project}\n${p}`
      let e = kept.get(id)
      if (!e) {
        const entry: { got?: unknown; reading: Promise<void> } = { reading: Promise.resolve() }
        // (a fetch's promise made the page's own, which raea's window may not hand back)
        entry.reading = Promise.resolve(fetch(fileUrl(project, p)))
          .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
          .catch(() => null)
          .then((got) => void (entry.got = got ?? null))
        kept.set(id, (e = entry))
      }
      if (e.got === undefined) void e.reading.then(() => live && bump((n) => n + 1))
    }
    return () => void (live = false)
  }, [project, key])
  const out = new Map<string, T>()
  if (!project) return out
  for (const p of paths) {
    const got = kept.get(`${project}\n${p}`)?.got
    if (ok(got)) out.set(p, got)
  }
  return out
}
