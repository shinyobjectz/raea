// Sessions started outside raea that are still open (docs/feed-tasks.feature FT3; Shane 11-13: "if an agent is
// currently running even if i have initiated the session myself in terminal or an app ... we should see it in the feed
// and see updates from it"). Nothing new is asked of any session: this reads what its harness already keeps.
//
// Claude Code keeps one file per open session, ~/.claude/sessions/<pid>.json ({pid, sessionId, cwd, name, status,
// updatedAt, ...}), gone when the session ends, and the session's transcript as it goes, <sessionId>.jsonl in its
// projects folder's entry for the session's folder (the folder's path, every non-alphanumeric a dash). So:
//   open     its file is there and its process is alive (a file left by a crash names a dead pid: not open)
//   working  the file says "busy"; anything else (waiting at its prompt, in a shell) is idle
//   updates  the transcript's last words, the tool call at hand, and its plan (the last TodoWrite)
//   topic    what it is on: the title it was renamed to (<sessionId>/custom-title.json), else the title Claude Code
//            keeps for it as it goes (the transcript's last ai-title line)
//   subagents  the ones it started (<sessionId>/subagents/agent-<id>.meta.json beside each one's transcript): what
//            each was asked to do, whether it still runs, and the call it is on
//   ended    it is no longer in this list (the page closes its bubble: src/feed/OutsideKeeper.tsx)
// Opened as a chat in raea, its whole transcript is read by outside-chat.ts.
// `raea show` names a Claude Code session's inbox claude-code-<first 8 of its id> (engine/cli show.ts posterOf), so
// the same name ties a session here to the items it posted and the tasks it marked. Other harnesses (Codex, Gemini,
// Kimi, ...) keep no file that says a session is open; until one is read here they are in the feed only by what they
// post.
import { execFile, execFileSync } from "node:child_process"
import { existsSync, openSync, readFileSync, readSync, readdirSync, closeSync, statSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import type { OutsideSession } from "../src/model/types.ts"
import type { Place } from "./show.ts"

export type { OutsideSession }

export const CLAUDE = () => process.env.RAEA_OUTSIDE_CLAUDE ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude")

/** A session's folder as Claude Code keeps it: its transcript is this plus .jsonl, its subagents and title inside. */
export const sessionFolder = (cwd: string, id: string, dir = CLAUDE()) => path.join(dir, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), id)

const alivePid = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // no permission to signal it still means it is there
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** The processes raea's own host started, at any depth: an ACP agent it launched runs Claude Code below it, and that
 *  session (kind "interactive" all the same) is raea's to show as its own chat, not again as one from outside (Shane
 *  11-14: two bubbles for one run, "these should be consolidated"). One `ps` a call; on Windows, which has no ps,
 *  the process table PowerShell last read (winParents). */
export function raeaStarted(root = process.pid): (pid: number) => boolean {
  let parent: Map<number, number>
  if (process.platform === "win32") parent = winParents()
  else
    try {
      parent = pairs(execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: 2000 }))
    } catch {
      return () => false
    }
  return (pid) => {
    for (let p = parent.get(pid), n = 0; p && p > 1 && n < 64; p = parent.get(p), n++) if (p === root) return true
    return false
  }
}

/** "pid ppid" lines as a map from each process to its parent. */
const pairs = (text: string) =>
  new Map(
    text
      .split("\n")
      .map((l) => l.trim().split(/\s+/).map(Number))
      .filter((p) => p.length === 2 && p.every(Number.isInteger)) as [number, number][],
  )

let win: { at: number; map: Map<number, number>; asking: boolean } = { at: 0, map: new Map(), asking: false }

/** Windows' process table as PowerShell's Get-CimInstance read it, at most 10 s old. Read off the host's thread: a
 *  PowerShell takes half a second to start, and /host/outside is asked every few seconds, so the first ask answers
 *  with none (a raea-started session may show as an outside one for a moment) and the next with the table. */
function winParents(): Map<number, number> {
  if (!win.asking && Date.now() - win.at > 10_000) {
    win.asking = true
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'],
      { encoding: "utf8", timeout: 15_000, maxBuffer: 8 << 20, windowsHide: true },
      (e, out) => (win = { at: Date.now(), map: e ? win.map : pairs(out), asking: false }),
    )
  }
  return win.map
}

/** The first JSON object in a file's text: a session file caught mid-rewrite can hold the old one's tail after it. */
function firstObject(text: string): Record<string, unknown> | null {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === "\\") i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === "{") depth++
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(0, i + 1)) as Record<string, unknown>
      } catch {
        return null
      }
    }
  }
  return null
}

/** The end of a file, whole lines only. */
function tail(file: string, bytes: number): string[] {
  const size = statSync(file).size
  const from = Math.max(0, size - bytes)
  const buf = Buffer.alloc(size - from)
  const fd = openSync(file, "r")
  try {
    readSync(fd, buf, 0, buf.length, from)
  } finally {
    closeSync(fd)
  }
  const lines = buf.toString("utf8").split("\n")
  return (from > 0 ? lines.slice(1) : lines).filter(Boolean)
}

export const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** A tool call in a few words: its description when it gives one, else what it's on. */
export function callLine(name: string, input: Record<string, unknown>): string {
  const on = [input.description, input.file_path, input.path, input.pattern, input.query, input.url, input.command].find((v) => typeof v === "string" && v.trim()) as string | undefined
  const what = on && (on === input.file_path || on === input.path) ? path.basename(on) : on
  return oneLine(what ? `${name}: ${what}` : name, 120)
}

type Update = Pick<OutsideSession, "said" | "doing" | "todos" | "topic">
const cache = new Map<string, { mtime: number; size: number; update: Update }>()

/** What a Claude Code transcript last says: read from its end, and again only when the file has changed. A
 *  subagent's own transcript (`sidechain`) is all its lines; a session's leaves its subagents' out. */
export function transcriptUpdate(file: string, sidechain = false): Update {
  if (!existsSync(file)) return {}
  const st = statSync(file)
  const hit = cache.get(file)
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.update
  const update: Update = {}
  let callAfterWords = true
  for (const line of tail(file, 256 * 1024).reverse()) {
    let row: { type?: string; isSidechain?: boolean; aiTitle?: unknown; message?: { content?: unknown } }
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    // the title Claude Code keeps for the session as it goes: the newest says what it is on now
    if (row.type === "ai-title" && typeof row.aiTitle === "string" && row.aiTitle.trim() && !update.topic) update.topic = oneLine(row.aiTitle, 120)
    // a subagent's lines aren't the session's own words
    if (row.type !== "assistant" || (row.isSidechain && !sidechain) || !Array.isArray(row.message?.content)) continue
    for (const part of [...(row.message!.content as { type?: string; text?: string; name?: string; input?: Record<string, unknown> }[])].reverse()) {
      if (part.type === "text" && part.text?.trim() && !update.said) {
        update.said = oneLine(part.text, 400)
        callAfterWords = false
      } else if (part.type === "tool_use" && part.name) {
        if (part.name === "TodoWrite" && !update.todos && Array.isArray(part.input?.todos)) {
          update.todos = (part.input!.todos as { content?: unknown; status?: unknown }[])
            .filter((t) => typeof t.content === "string")
            .slice(0, 40)
            .map((t) => ({ content: oneLine(t.content as string, 200), status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending" }))
        } else if (callAfterWords && !update.doing && part.name !== "TodoWrite") update.doing = callLine(part.name, part.input ?? {})
      }
    }
    if (update.said && update.todos && update.topic) break
  }
  cache.set(file, { mtime: st.mtimeMs, size: st.size, update })
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  return update
}

type Sub = NonNullable<OutsideSession["subagents"]>[number]
const metas = new Map<string, { mtime: number; meta: { description?: unknown; agentType?: unknown; finished?: unknown } }>()
/** A subagent that hasn't said it finished and hasn't written for this long has stopped (its session was closed on it). */
const STALE = 10 * 60_000

/** The subagents a session started, from what Claude Code keeps beside its transcript: every one still running, newest
 *  first, with the call it is on, then the three that finished last; and how many have finished in all. */
export function subagentsOf(folder: string, now = Date.now()): { subagents?: Sub[]; subagentsDone?: number } {
  const dir = path.join(folder, "subagents")
  if (!existsSync(dir)) return {}
  const all = readdirSync(dir).flatMap((f) => {
    if (!/^agent-[\w-]+\.meta\.json$/.test(f)) return []
    try {
      const file = path.join(dir, f)
      const at = statSync(file).mtimeMs
      const hit = metas.get(file)
      const meta = hit && hit.mtime === at ? hit.meta : (JSON.parse(readFileSync(file, "utf8")) as { description?: unknown; agentType?: unknown; finished?: unknown })
      metas.set(file, { mtime: at, meta })
      const log = file.replace(/\.meta\.json$/, ".jsonl")
      const wrote = existsSync(log) ? statSync(log).mtimeMs : at
      const running = meta.finished !== true && now - wrote < STALE
      return [{ id: f.slice(6, -10), what: oneLine(typeof meta.description === "string" && meta.description.trim() ? meta.description : "A subagent", 120), type: typeof meta.agentType === "string" ? meta.agentType : "general-purpose", running, wrote, log }]
    } catch {
      return []
    }
  })
  if (!all.length) return {}
  const newest = (a: { wrote: number }, b: { wrote: number }) => b.wrote - a.wrote
  const running = all.filter((a) => a.running).sort(newest)
  const done = all.filter((a) => !a.running).sort(newest)
  const subagents = [...running, ...done.slice(0, 3)].map(({ wrote: _, log, ...a }) => {
    const doing = a.running ? transcriptUpdate(log, true).doing : undefined
    return { ...a, ...(doing ? { doing } : {}) }
  })
  return { subagents, subagentsDone: done.length }
}

/** The title the person renamed the session to, if they did. */
function renamed(folder: string): string | undefined {
  try {
    const t = (JSON.parse(readFileSync(path.join(folder, "custom-title.json"), "utf8")) as { customTitle?: unknown }).customTitle
    return typeof t === "string" && t.trim() ? oneLine(t, 120) : undefined
  } catch {
    return undefined
  }
}

const inside =(dir: string, cwd: string) => cwd === dir || cwd.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

/** Claude Code's open sessions on this computer. `alive` and `dir` are the tests'. */
export function claudeSessions(places: Place[], dir = CLAUDE(), alive: (pid: number) => boolean = alivePid, ours?: (pid: number) => boolean): OutsideSession[] {
  const sessions = path.join(dir, "sessions")
  if (!existsSync(sessions)) return []
  // the process table read once, and only when there's a live session to test against it (on Windows a PowerShell)
  let table: ((pid: number) => boolean) | undefined
  const mine = (pid: number) => (table ??= ours ?? raeaStarted())(pid)
  const out: OutsideSession[] = []
  for (const f of readdirSync(sessions)) {
    if (!/^\d+\.json$/.test(f)) continue
    let s: Record<string, unknown> | null = null
    try {
      s = firstObject(readFileSync(path.join(sessions, f), "utf8"))
    } catch {
      continue
    }
    const pid = Number(s?.pid)
    const id = typeof s?.sessionId === "string" ? s.sessionId : ""
    const cwd = typeof s?.cwd === "string" ? s.cwd : ""
    // a person's own session: one a program drives (the raea app's agents, an SDK run) is that program's to show
    if (!s || !id || !cwd || !Number.isInteger(pid) || s.kind !== "interactive" || !alive(pid) || mine(pid)) continue
    const iso = (v: unknown) => new Date(typeof v === "number" ? v : Date.now()).toISOString()
    const folder = sessionFolder(cwd, id, dir)
    const read = transcriptUpdate(`${folder}.jsonl`)
    const topic = renamed(folder) ?? read.topic
    out.push({
      id,
      harness: "Claude Code",
      name: typeof s.name === "string" && s.name.trim() ? oneLine(s.name, 80) : "Claude Code",
      inbox: `claude-code-${id.replace(/[^\w.-]/g, "").slice(0, 8)}`,
      cwd,
      projects: places.filter((p) => inside(p.dir, cwd)).map((p) => p.project),
      state: s.status === "busy" ? "working" : "idle",
      started: iso(s.startedAt),
      updated: iso(s.updatedAt ?? s.startedAt),
      ...read,
      ...(topic ? { topic } : {}),
      ...subagentsOf(folder),
    })
  }
  // oldest first; two that started in the same millisecond keep one order, by id
  return out.sort((a, b) => a.started.localeCompare(b.started) || a.id.localeCompare(b.id))
}

/** Whether the Claude Code session with this id is open now (its terminal or app still has it). */
export function outsideOpen(id: string, dir = CLAUDE(), alive: (pid: number) => boolean = alivePid): boolean {
  const sessions = path.join(dir, "sessions")
  if (!existsSync(sessions)) return false
  return readdirSync(sessions).some((f) => {
    if (!/^\d+\.json$/.test(f)) return false
    try {
      const s = firstObject(readFileSync(path.join(sessions, f), "utf8"))
      return s?.sessionId === id && Number.isInteger(Number(s.pid)) && alive(Number(s.pid))
    } catch {
      return false
    }
  })
}

/** Every open session started outside raea, oldest first. */
export async function outsideSessions(all?: Place[]): Promise<{ sessions: OutsideSession[] }> {
  const { places } = await import("./show.ts")
  return { sessions: claudeSessions(all ?? (await places())) }
}
