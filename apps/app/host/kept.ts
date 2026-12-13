// An answer kept while what it was read from stands. The host asked raea (a process of its own, 0.1 s) for a
// workspace's projects on nearly every request that names a project: a page opening read 2 a project (its feed and
// its brief), a grid of thumbnails one a tile, and under that load each waited seconds behind the rest (0.1.4:
// 54 projects' feeds took 4.8 s to answer; a library's listing behind them, 2.3 s).
import { statSync } from "node:fs"

interface Kept<T> { stamp: string; value: Promise<T> }

/** `make()` for `key`, once for as long as `stamp()` says the same (a file's size and time): asks that come while
 *  one is being made share it, and a failure isn't kept. */
export function keptWhile<T>(store: Map<string, Kept<T>>, key: string, stamp: () => string, make: () => Promise<T>): Promise<T> {
  const now = stamp()
  const had = store.get(key)
  if (had && had.stamp === now) return had.value
  const value = make()
  store.set(key, { stamp: now, value })
  value.catch(() => store.get(key)?.value === value && store.delete(key))
  return value
}

export const keptStore = <T,>() => new Map<string, Kept<T>>()

/** A file's size and time as a stamp, "-" when it isn't there. */
export function stampOf(file: string): string {
  try {
    const s = statSync(file)
    return `${s.size}:${s.mtimeMs}`
  } catch {
    return "-"
  }
}
