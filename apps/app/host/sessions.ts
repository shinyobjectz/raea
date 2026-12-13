// What every agent session said and did, kept on this computer (Shane 11-09: "is everything the agent does saved"): one
// JSON line per update (its messages, thoughts, tool calls and their results, the person's words), appended to
// ~/.raea/sessions/<connection>.jsonl (RAEA_SESSIONS_DIR) as the page sees them, and read back when the session opens
// again after a reload or a restart. Kept here, not in the project's folder: a session's words aren't the project's
// files, and they never go into its repo.
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { lighten } from "../src/acp/lighten.ts"

export const SESSIONS_DIR = () => process.env.RAEA_SESSIONS_DIR ?? path.join(homedir(), ".raea", "sessions")

/** A session's id as a file name: a connection id, letters, digits, dot, dash and underscore. */
export function sessionFile(conn: unknown): string {
  if (typeof conn !== "string" || !/^[A-Za-z0-9][\w.-]{0,200}$/.test(conn) || conn.includes("..")) throw new Error(`not a session id: ${JSON.stringify(conn)}`)
  return path.join(SESSIONS_DIR(), `${conn}.jsonl`)
}

/** Appends the updates, one line each, each with when it was kept (`keptAt`, ms) unless it says already: a chat's
 *  history folds into its sittings by them (src/agent/history.ts). */
export function appendSession(conn: unknown, updates: unknown): { saved: number } {
  if (!Array.isArray(updates)) throw new Error("updates is a list")
  if (!updates.length) return { saved: 0 }
  const file = sessionFile(conn)
  mkdirSync(path.dirname(file), { recursive: true })
  const now = Date.now()
  appendFileSync(file, updates.map((u) => `${JSON.stringify(u && typeof u === "object" && !Array.isArray(u) && typeof (u as { keptAt?: unknown }).keptAt !== "number" ? { ...u, keptAt: now } : u)}\n`).join(""))
  return { saved: updates.length }
}

/** How much of a kept session one read gives: the person's last TURNS turns, and fewer when they hold more than SOFT
 *  characters of updates (lightened); and never more than HARD, cut between any two updates then. */
const TURNS = 12
const SOFT = 1_500_000
const HARD = 4_000_000
/** What a chat reads from all of its history however far back it has read: the latest of each (its plan, its slash
 *  commands, its mode and options, its name, how full its context is). */
const STATE = new Set(["plan", "available_commands_update", "current_mode_update", "config_option_update", "session_info_update", "usage_update"])
const BLOCK = 1 << 20

/** A kept line's kind (its sessionUpdate), from its first bytes: the page writes it first. */
function kindOf(line: Buffer): string {
  return /"sessionUpdate":"(\w+)"/.exec(line.subarray(0, 240).toString("utf8"))?.[1] ?? ""
}

/** The file's lines from byte `end` back to its start, newest first, each with the byte it starts at. */
function* backwards(fd: number, end: number): Generator<{ at: number; line: Buffer }> {
  let pos = end
  let buf = Buffer.alloc(0)
  while (true) {
    for (let i = buf.lastIndexOf(10); i >= 0; i = buf.lastIndexOf(10)) {
      const line = buf.subarray(i + 1)
      buf = buf.subarray(0, i)
      if (line.length) yield { at: pos + i + 1, line }
    }
    if (pos === 0) break
    const n = Math.min(BLOCK, pos)
    pos -= n
    const b = Buffer.alloc(n)
    readSync(fd, b, 0, n, pos)
    buf = Buffer.concat([b, buf])
  }
  if (buf.length) yield { at: 0, line: buf }
}

/** A kept session read from its end, a stretch at a time (11-16: "loading a thread naturally compacts into groups over
 *  time so history isn't always all loaded at once and can be lazy loaded as needed"): the updates from the start of
 *  the person's TURNS-th last turn before byte `before` (the file's end when not given) up to it, oldest first, each
 *  lightened (src/acp/lighten.ts), and where they start, for the next read to go on from. A line that doesn't parse
 *  (a write cut off) is skipped. With `until` (a feed message's id), it goes back at least as far as the turn that
 *  message went out in, so a chat opens at a message from long ago. A read from the end also gives the latest of each
 *  of the session's STATE updates from before what it gives, ahead of it. */
export function readSession(conn: unknown, o: { before?: unknown; turns?: unknown; until?: unknown } = {}): { updates: unknown[]; before: number; more: boolean } {
  const file = sessionFile(conn)
  if (!existsSync(file)) return { updates: [], before: 0, more: false }
  const fd = openSync(file, "r")
  try {
    const size = fstatSync(fd).size
    const end = typeof o.before === "number" && Number.isInteger(o.before) && o.before >= 0 ? Math.min(o.before, size) : size
    const turns = typeof o.turns === "number" && o.turns >= 1 ? Math.floor(o.turns) : TURNS
    const until = typeof o.until === "string" && o.until ? `"message":${JSON.stringify(o.until)}` : undefined
    const picked: unknown[] = []
    let found = !until
    let runs = 0
    let held = 0
    let newerIsPerson = false
    let cut = 0
    const lines = backwards(fd, end)
    for (const { at, line } of lines) {
      const kind = kindOf(line)
      const person = kind === "user_message_chunk"
      // between a turn of the person's and what came before it: enough read, or more than enough
      if (found && ((newerIsPerson && !person && (runs >= turns || held >= SOFT)) || held >= HARD)) {
        cut = at + line.length + 1
        break
      }
      if (person && !newerIsPerson) runs++
      newerIsPerson = person
      if (!found && line.includes(until!)) found = true
      try {
        const u = JSON.parse(line.toString("utf8")) as unknown
        held += line.length - lighten(u)
        picked.push(u)
      } catch {
        // a write cut off
      }
    }
    // the state a chat reads from all of its history, from before what this read gives
    const state: unknown[] = []
    if (cut > 0 && o.before === undefined) {
      const want = new Set(STATE)
      for (const { line } of backwards(fd, cut)) {
        const kind = kindOf(line)
        if (!want.has(kind)) continue
        want.delete(kind)
        try {
          state.push(JSON.parse(line.toString("utf8")))
        } catch {
          want.add(kind)
        }
        if (!want.size) break
      }
    }
    return { updates: [...state.reverse(), ...picked.reverse()], before: cut, more: cut > 0 }
  } finally {
    closeSync(fd)
  }
}

/** The agent's own session behind a conversation (the id it gave in session/new), kept with what it was opened as
 *  (`key`: the agent and folder), so opening the conversation again takes that session up (ACP session/resume or
 *  session/load) and the agent remembers it all itself. A different agent or folder starts fresh. */
export function keptAgentSession(conn: unknown, key: string): string | undefined {
  return keptAgent(conn, key)?.session
}

/** The kept agent session and whether it is still an outside session's that the chat only follows (outside-chat.ts
 *  adopt): one raea hasn't taken up yet. */
export function keptAgent(conn: unknown, key: string): { session: string; mirror?: boolean } | undefined {
  try {
    const kept = JSON.parse(readFileSync(sessionFile(conn).replace(/\.jsonl$/, ".agent.json"), "utf8")) as { key?: string; session?: string; mirror?: unknown }
    return kept.key === key && typeof kept.session === "string" && kept.session ? { session: kept.session, ...(kept.mirror === true ? { mirror: true } : {}) } : undefined
  } catch {
    return undefined
  }
}

/** What a kept agent session is kept under: the agent (its registry id or command, and its arguments) and the folder
 *  it runs in. */
export const keptKey = (launch: { registry?: string; command?: string; args?: string[] }, cwd: string) => JSON.stringify([launch.registry ?? launch.command, launch.args ?? [], cwd])

export function keepAgentSession(conn: unknown, key: string, session: string) {
  const file = sessionFile(conn).replace(/\.jsonl$/, ".agent.json")
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ key, session, at: new Date().toISOString() }))
}
