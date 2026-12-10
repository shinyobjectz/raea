// The box's volume kept from filling: when it's over ROOM_HIGH used, the rendered videos (out/**/*.mp4) and stills
// prechecks (.raea-precheck/) of the threads idle longest go, oldest first, until it's under ROOM_LOW. A cut was sent to
// the API's storage when it was published, so its link and its review keep working; a later turn on that thread renders
// what it needs again. Threads idle a day go first; ones idle 2 hours only when that isn't enough.
// 12-08, round 79: raea-box-4's 98 GB held 562 delivered cuts (53 GB) in 97 threads, and client D's render failed on
// ENOSPC sending its bundle
import { readdirSync, rmSync, statfsSync, statSync } from "node:fs"
import path from "node:path"

/** the volume's used share above which room is made, and the share it's brought under */
export const ROOM_HIGH = 0.75
export const ROOM_LOW = 0.6
/** a thread idle this long gives its videos up first; idle the shorter, only when that isn't enough */
export const IDLE_FIRST_MS = 24 * 3600_000
export const IDLE_LAST_MS = 2 * 3600_000
const EVERY_MS = 10 * 60_000

/** the volume's used share */
export function usedShare(dir: string): number {
  const s = statfsSync(dir)
  return s.blocks > 0 ? 1 - s.bavail / s.blocks : 0
}

const mtime = (p: string) => {
  try {
    return statSync(p).mtimeMs
  } catch {
    return 0
  }
}

/** when a thread was last worked in: its last save (.git), its own files at the top, its cuts. Not .raea-cloud, whose
 *  originals' links are refreshed in every thread */
export function lastWorked(dir: string): number {
  let at = Math.max(mtime(path.join(dir, ".git", "index")), mtime(path.join(dir, ".git", "logs", "HEAD")), mtime(path.join(dir, "out", "cuts")))
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) if (e.name !== ".raea-cloud" && e.name !== ".raea-precheck") at = Math.max(at, mtime(path.join(dir, e.name)))
  } catch {}
  return at
}

/** what can go from a thread: its videos under out/ and its stills prechecks */
export function spare(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    let es
    try {
      es = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of es) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile() && e.name.endsWith(".mp4")) out.push(p)
    }
  }
  walk(path.join(dir, "out"))
  try {
    if (statSync(path.join(dir, ".raea-precheck")).isDirectory()) out.push(path.join(dir, ".raea-precheck"))
  } catch {}
  return out
}

/** room made on the volume holding `threads` (WORK/threads): what went, and the share used after. `used` and `now` for
 *  tests */
export function makeRoom(threads: string, used: () => number = () => usedShare(threads), now = Date.now()): { freed: number; threads: number; used: number } {
  let u = used()
  const r = { freed: 0, threads: 0, used: u }
  if (u <= ROOM_HIGH) return r
  let ts: { dir: string; at: number }[] = []
  try {
    ts = readdirSync(threads, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => ({ dir: path.join(threads, e.name), at: lastWorked(path.join(threads, e.name)) }))
      .sort((a, b) => a.at - b.at)
  } catch {
    return r
  }
  for (const idle of [IDLE_FIRST_MS, IDLE_LAST_MS])
    for (const t of ts) {
      if (u <= ROOM_LOW) break
      if (now - t.at < idle) continue
      const gone = spare(t.dir)
      if (!gone.length) continue
      for (const p of gone) {
        try {
          const s = statSync(p)
          r.freed += s.isFile() ? s.size : 0
          rmSync(p, { recursive: true, force: true })
        } catch {}
      }
      r.threads++
      u = used()
    }
  r.used = u
  return r
}

/** makeRoom now and every 10 minutes, each time it made room said through `say` */
export function keepRoom(threads: string, say: (line: string) => void): ReturnType<typeof setInterval> {
  const once = () => {
    try {
      const r = makeRoom(threads)
      if (r.threads) say(`raea cloud: the volume was over ${Math.round(ROOM_HIGH * 100)}% used; ${(r.freed / 1e9).toFixed(1)} GB of rendered videos and stills went from ${r.threads} idle thread(s), ${Math.round(r.used * 100)}% used now`)
    } catch (e) {
      say(`raea cloud: room on the volume wasn't made: ${e}`)
    }
  }
  once()
  const t = setInterval(once, EVERY_MS)
  t.unref()
  return t
}
