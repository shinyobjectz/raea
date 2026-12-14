// A box on a Fly Machine stops itself when nothing is going on (12-03: the boxes moved off Sprites, which paused on
// their own; a Machine runs, and bills, until something stops it). Fly's proxy starts a stopped Machine again on the
// next request, so a box only has to know when it's idle: then the server exits 0, the entrypoint saves and exits, and
// the Machine (restart policy on-failure) stays stopped.
//
// Idle is all of: no request for `quietMs`, no connection open (an agent's ACP socket, a shell's stream), nothing the
// server runs, no process anywhere working in the box's work folder (a render, the footage prep, an agent's
// background job: each runs in a project's folder), and no hold. A hold is the file HOLD_FILE touched within
// `holdMs`: raea cloud touches it while the box's bot has a project at work, never while one waits for a person.
//
// Off unless RAEA_CLOUD_IDLE_STOP_MIN is set (the Fly image sets it), so a box elsewhere never stops itself.
import { readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs"
import type { Server } from "node:http"
import path from "node:path"

const HOLD_FILE = ".raea-hold"

/** a process other than this one (and its parents) whose working folder is under `work` */
function workingIn(work: string, self = process.pid): number[] {
  const mine = new Set<number>()
  for (let p = self; p > 1; ) {
    mine.add(p)
    try {
      // /proc/PID/stat: "PID (name) STATE PPID ...", the name in brackets may hold spaces
      const stat = readFileSync(`/proc/${p}/stat`, "utf8")
      p = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])
    } catch {
      break
    }
  }
  const out: number[] = []
  let pids: string[] = []
  try {
    pids = readdirSync("/proc").filter((d) => /^\d+$/.test(d))
  } catch {
    return out
  }
  // the folder by the name it's given and by its real one: /proc says where a process is with no symlink in the way, and
  // a Fly box's work folder is /home/sprite/work, a link to /home/raea/work (12-03: a 64 GB unpack in it was taken for
  // idle and the box stopped under it)
  const roots = [path.resolve(work) + "/"]
  try {
    roots.push(realpathSync(work) + "/")
  } catch {}
  for (const d of pids) {
    const pid = Number(d)
    if (mine.has(pid)) continue
    try {
      const cwd = readlinkSync(`/proc/${d}/cwd`) + "/"
      if (roots.some((r) => cwd.startsWith(r))) out.push(pid)
    } catch {}
  }
  return out
}

export interface IdleOptions {
  server: Server
  work: string
  home: string
  /** whether the server itself has something running (an agent, a shell, a job) */
  busy: () => boolean
  quietMs: number
  holdMs?: number
  everyMs?: number
  log?: (line: string) => void
  exit?: () => void
}

/** watches for the box going idle and exits when it has been idle a whole `quietMs`; returns what marks a request */
export function stopWhenIdle(o: IdleOptions): { touch: (what?: string) => void; stop: () => void } {
  let last = Date.now()
  let first = true
  const holdMs = o.holdMs ?? 10 * 60_000
  const log = o.log ?? ((l) => process.stderr.write(l + "\n"))
  const exit = o.exit ?? (() => process.exit(0))
  const why = (): string | null => {
    if (Date.now() - last < o.quietMs) return "a request came lately"
    if (o.busy()) return "the server runs something"
    try {
      const held = statSync(path.join(o.home, HOLD_FILE)).mtimeMs
      if (Date.now() - held < holdMs) return "a project holds it"
    } catch {}
    const w = workingIn(o.work)
    if (w.length) return `${w.length} processes work in ${o.work}`
    return null
  }
  const timer = setInterval(() => {
    o.server.getConnections((e, n) => {
      if (!e && n > 0) return
      if (why()) return
      log(`raea-cloud: idle for ${Math.round(o.quietMs / 60_000)} min (no request, connection, process or hold): stopping, so the machine stops`)
      clearInterval(timer)
      o.server.close()
      exit()
    })
  }, o.everyMs ?? 30_000)
  timer.unref()
  // the request that started the box, or kept it up after a quiet minute, is said: who keeps a box up is read off its
  // log: raea-2 was once started and kept up all day by requests nobody could name
  const touch = (what?: string) => {
    if (what && (first || Date.now() - last > 60_000)) log(`raea-cloud: kept up by ${what}${first ? " (the first request since it started)" : ""}`)
    first = false
    last = Date.now()
  }
  return { touch, stop: () => clearInterval(timer) }
}
