// The renders running now, for the chat's meter (the developer, 11-16: "in the chat ui having something that if its
// rendering we can see a progress meter"). raea writes a small file for each render while it runs (raea
// runtime/encode/src/progress.rs: ~/.raea/renders/<pid>-<n>.json, {pid, out, cwd, frames, done, started,
// updated}) and takes it away when it ends; one whose process is gone (it was killed) is passed over and taken away
// here. POST /host/renders {project, workspace}: the ones working in that project's folder (run there, or writing
// into it), oldest first.
import { readdirSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

export interface Render {
  pid: number
  /** the file or folder it writes, absolute */
  out: string
  /** where it was run from */
  cwd: string
  frames: number
  done: number
  /** ms since the epoch */
  started: number
  updated: number
}

export const rendersDir = () => process.env.RAEA_RENDERS || path.join(os.homedir(), ".raea", "renders")

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // there, but not this user's to signal
    return (e as { code?: string }).code === "EPERM"
  }
}

const isRender = (r: unknown): r is Render => {
  const x = r as Partial<Render> | null
  return !!x && typeof x.pid === "number" && typeof x.out === "string" && typeof x.frames === "number" && typeof x.done === "number"
}

/** Every render running now, oldest first. */
export function rendersNow(dir = rendersDir(), live = alive): Render[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const out: Render[] = []
  for (const n of names) {
    if (!n.endsWith(".json")) continue
    const file = path.join(dir, n)
    let r: unknown
    try {
      r = JSON.parse(readFileSync(file, "utf8"))
    } catch {
      continue
    }
    if (!isRender(r)) continue
    if (!live(r.pid)) {
      rmSync(file, { force: true })
      continue
    }
    out.push({ ...r, cwd: typeof r.cwd === "string" ? r.cwd : "", started: Number(r.started) || 0, updated: Number(r.updated) || 0 })
  }
  return out.sort((a, b) => a.started - b.started)
}

const within = (p: string, dir: string) => !!p && (p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep))

/** The renders working in `dir`: run from it or inside it, or writing into it. */
export const rendersIn = (dir: string, all = rendersNow()) => all.filter((r) => within(r.cwd, dir) || within(r.out, dir))
