// An agent VM ends itself when nothing is going on: its server (deploy/host/agents.py) starts it again at the
// project's next request, so all it has to know is when it's idle. Then this process exits 0, and the VM with it.
//
// Idle is all of: no request for `quietMs`, no connection open (an agent's ACP socket, a shell's stream), nothing this
// process runs, and no process anywhere working in the work folder (a render, the footage prep, an agent's background
// job: each runs in a project's folder).
//
// Off unless RAEA_CLOUD_IDLE_STOP_MIN is set (agents.py sets it), so raea's own app never stops itself.
import { readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs"
import type { Server } from "node:http"
import path from "node:path"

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
  // an agent VM's work folder may be a link (12-03: a 64 GB unpack in one was taken for idle and stopped under it)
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
  /** whether the server itself has something running (an agent, a shell, a job) */
  busy: () => boolean
  quietMs: number
  everyMs?: number
  log?: (line: string) => void
  exit?: () => void
}

/** watches for the VM going idle and exits when it has been idle a whole `quietMs`; returns what marks a request */
export function stopWhenIdle(o: IdleOptions): { touch: (what?: string) => void; doing: () => string | null; stop: () => void } {
  let last = Date.now()
  let first = true
  const log = o.log ?? ((l) => process.stderr.write(l + "\n"))
  const exit = o.exit ?? (() => process.exit(0))
  const doing = (): string | null => {
    if (o.busy()) return "the server runs something"
    const w = workingIn(o.work)
    return w.length ? `${w.length} processes work in ${o.work}` : null
  }
  const timer = setInterval(() => {
    o.server.getConnections((e, n) => {
      if (!e && n > 0) return
      if (Date.now() - last < o.quietMs || doing()) return
      log(`raea-cloud: idle for ${Math.round(o.quietMs / 60_000)} min (no request, connection or process): stopping`)
      clearInterval(timer)
      o.server.close()
      exit()
    })
  }, o.everyMs ?? 30_000)
  timer.unref()
  // the request that started the VM, or kept it up after a quiet minute, is said: who keeps one up is read off its log
  const touch = (what?: string) => {
    if (what && (first || Date.now() - last > 60_000)) log(`raea-cloud: kept up by ${what}${first ? " (the first request since it started)" : ""}`)
    first = false
    last = Date.now()
  }
  return { touch, doing, stop: () => clearInterval(timer) }
}
