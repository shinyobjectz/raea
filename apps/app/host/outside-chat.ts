// A session started outside raea, opened as a chat in raea (docs/feed-tasks.feature FT3c; Shane 11-13: "even if i
// started the chat or session out of raea app i can open up the chat in a raea chat ui").
//
// Its transcript, as Claude Code keeps it (host/outside.ts), is read into the updates raea's chat draws
// (src/acp/protocol.ts): the person's words, its replies and thinking, each tool call with its result (an edit as its
// diff), and its plan. A subagent's lines, the harness's own notes and a command's wrapper are left out.
//
// Adopting it makes it one of raea's chats: its history is written where raea keeps a chat's (host/sessions.ts), and
// its Claude Code session is kept as the chat's agent session, marked `mirror`, so the hub takes it up when the person
// first writes (hub.ts open): forked while the terminal still has it open (the terminal's session goes on by itself),
// resumed once it has ended. Until then the chat follows the transcript (`chat`), from where it last read; once raea has
// taken the session up (the hub keeps it without the mark), it is raea's and is left alone.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { PlanEntry, SessionUpdate, ToolKind } from "../src/acp/protocol.ts"
import { CLAUDE, callLine, outsideOpen, sessionFolder } from "./outside.ts"
import { sessionFile } from "./sessions.ts"
import { osWords } from "../src/lib/machine.ts"

type Part = { type?: string; text?: string; thinking?: string; name?: string; id?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean }

const KIND: Record<string, ToolKind> = { Read: "read", NotebookRead: "read", Edit: "edit", MultiEdit: "edit", Write: "edit", NotebookEdit: "edit", Bash: "execute", BashOutput: "execute", Grep: "search", Glob: "search", LS: "search", ToolSearch: "search", WebFetch: "fetch", WebSearch: "fetch" }

/** What the harness put at the person's prompt that the person didn't write: a command's wrapper or output, a hook's
 *  or the harness's note, a background job's notice, the summary written when it compacted. */
const NOT_SAID = /^\s*(<command-|<local-command|<system-reminder>|<task-notification>|<bash-|<user-prompt-submit-hook>|Caveat: |This session is being continued from a previous conversation)/

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s)
const textIn = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p: Part) => (p?.type === "text" && typeof p.text === "string" ? p.text : "")).filter(Boolean).join("\n") : ""

/** A Claude Code transcript's lines as raea chat updates, oldest first. */
export function chatUpdates(lines: string[]): SessionUpdate[] {
  const out: SessionUpdate[] = []
  const plans = new Set<string>()
  // a run of words from one side is one message: a second block is a new paragraph of it
  const words = (who: "user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk", text: string) => {
    const last = out[out.length - 1]
    out.push({ sessionUpdate: who, content: { type: "text", text: last?.sessionUpdate === who ? `\n\n${text}` : text } } as SessionUpdate)
  }
  for (const line of lines) {
    let row: { type?: string; isSidechain?: boolean; isMeta?: boolean; message?: { content?: unknown } }
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (row.isSidechain || row.isMeta) continue
    const content = row.message?.content
    if (row.type === "user") {
      const said = (typeof content === "string" ? [content] : Array.isArray(content) ? content.filter((p: Part) => p?.type === "text").map((p: Part) => p.text ?? "") : []).filter((t) => t.trim() && !NOT_SAID.test(t)).join("\n\n")
      if (said.trim()) words("user_message_chunk", said)
      if (!Array.isArray(content)) continue
      for (const p of content as Part[]) {
        if (p?.type !== "tool_result" || !p.tool_use_id || plans.has(p.tool_use_id)) continue
        const result = textIn(p.content).trim()
        out.push({ sessionUpdate: "tool_call_update", toolCallId: p.tool_use_id, status: p.is_error ? "failed" : "completed", ...(result ? { content: [{ type: "content", content: { type: "text", text: clip(result, 1500) } }] } : {}) })
      }
    } else if (row.type === "assistant" && Array.isArray(content)) {
      for (const p of content as Part[]) {
        if (p?.type === "text" && p.text?.trim()) words("agent_message_chunk", p.text)
        else if (p?.type === "thinking" && p.thinking?.trim()) words("agent_thought_chunk", p.thinking)
        else if (p?.type === "tool_use" && p.id && p.name) {
          const input = p.input ?? {}
          if (p.name === "TodoWrite" && Array.isArray(input.todos)) {
            plans.add(p.id)
            const entries: PlanEntry[] = (input.todos as { content?: unknown; status?: unknown }[]).filter((t) => typeof t.content === "string").map((t) => ({ content: t.content as string, priority: "medium", status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending" }))
            out.push({ sessionUpdate: "plan", entries })
            continue
          }
          const file = typeof input.file_path === "string" ? input.file_path : undefined
          // an edit shows as what it changed; a file written, as what it holds
          const diff =
            file && p.name === "Edit" && typeof input.new_string === "string"
              ? { type: "diff" as const, path: file, oldText: clip(String(input.old_string ?? ""), 4000), newText: clip(input.new_string, 4000) }
              : file && p.name === "Write" && typeof input.content === "string"
                ? { type: "diff" as const, path: file, oldText: null, newText: clip(input.content, 4000) }
                : undefined
          // what it was called with, when that's small enough to read
          const raw = JSON.stringify(input)
          out.push({ sessionUpdate: "tool_call", toolCallId: p.id, title: callLine(p.name, input), kind: KIND[p.name] ?? "other", status: "in_progress", ...(raw.length <= 2000 ? { rawInput: input } : {}), ...(diff ? { content: [diff] } : {}), ...(file ? { locations: [{ path: file }] } : {}) })
        }
      }
    }
  }
  return out
}

/** At most this much of a transcript is read when a chat opens: its newest part, from a whole line. */
const OPEN_BYTES = 6 * 1024 * 1024
/** At most this many updates go into the chat when it opens. */
const MOST = 4000

/** The transcript's updates from byte `from` (0: its newest part, as a chat opens), to its last whole line; `at` is
 *  where the next read starts, and `earlier` says older lines were left out. */
export function readChat(file: string, from = 0): { updates: SessionUpdate[]; at: number; earlier: boolean } {
  const size = statSync(file).size
  const start = from > 0 ? Math.min(from, size) : Math.max(0, size - OPEN_BYTES)
  const buf = Buffer.alloc(size - start)
  const fd = openSync(file, "r")
  try {
    readSync(fd, buf, 0, buf.length, start)
  } finally {
    closeSync(fd)
  }
  // only whole lines: one being written now is read next time
  const end = buf.lastIndexOf(0x0a) + 1
  const lines = buf.subarray(0, end).toString("utf8").split("\n").filter(Boolean)
  // a read from the middle of the file starts inside a line: that line is left out
  const whole = from === 0 && start > 0 ? lines.slice(1) : lines
  const updates = chatUpdates(whole)
  return { updates: from === 0 ? updates.slice(-MOST) : updates, at: start + end, earlier: from === 0 && (start > 0 || updates.length > MOST) }
}

const ID = /^[0-9a-f][0-9a-f-]{7,63}$/i

/** The transcript of the Claude Code session `id` that ran in `cwd`, or why it can't be read. */
function transcript(id: unknown, cwd: unknown, dir?: string): string {
  if (typeof id !== "string" || !ID.test(id)) throw new Error("not a Claude Code session id")
  if (typeof cwd !== "string" || !path.isAbsolute(cwd) || cwd.includes("\0")) throw new Error("a session's folder is an absolute path")
  const file = `${sessionFolder(cwd, id, dir)}.jsonl`
  if (!existsSync(file)) throw new Error(osWords("Claude Code keeps no transcript of that session on this Mac"))
  return file
}

const agentFile = (conn: unknown) => sessionFile(conn).replace(/\.jsonl$/, ".agent.json")
/** The chat's kept agent session while it still follows the outside one: raea hasn't taken it up yet. */
function mirroring(conn: unknown): { session: string } | undefined {
  try {
    const kept = JSON.parse(readFileSync(agentFile(conn), "utf8")) as { session?: unknown; mirror?: unknown }
    return kept.mirror === true && typeof kept.session === "string" ? { session: kept.session } : undefined
  } catch {
    return undefined
  }
}

/** The outside session `id` as raea's dashboard shows it (v3's Chats, board-simple outside.js), read and never adopted:
 *  its newest updates (or those since byte `from`), where to read on from, and whether its terminal still has it open.
 *  Shane 11-28: "connected agent sessions ... outside ones like Claude Code" at the top of the Inbox, opened as a chat. */
export function look(o: { id?: unknown; cwd?: unknown; from?: unknown }, dir?: string): { updates: SessionUpdate[]; at: number; earlier: boolean; open: boolean } {
  const file = transcript(o.id, o.cwd, dir)
  const { updates, at, earlier } = readChat(file, typeof o.from === "number" && o.from > 0 ? o.from : 0)
  return { updates, at, earlier, open: outsideOpen(o.id as string, dir) }
}

/** A Claude Code session, open or closed, by its inbox's name (`claude-code-<first 8 of its id>`): its id and the
 *  folder it ran in, read off its transcript; null when this Mac keeps none (another harness's, or deleted). */
export function sessionByInbox(inbox: string, dir = CLAUDE()): { id: string; cwd: string } | null {
  const m = /^claude-code-([\w.-]{1,8})$/.exec(inbox)
  if (!m) return null
  const root = path.join(dir, "projects")
  let best: { id: string; file: string; at: number } | null = null
  for (const folder of existsSync(root) ? readdirSync(root) : []) {
    let names: string[] = []
    try { names = readdirSync(path.join(root, folder)) } catch { continue }
    for (const n of names) {
      if (!n.endsWith(".jsonl") || !n.startsWith(m[1])) continue
      const file = path.join(root, folder, n), at = statSync(file).mtimeMs
      if (!best || at > best.at) best = { id: n.slice(0, -6), file, at }
    }
  }
  if (!best) return null
  // its folder, as its lines say (the transcript's folder name lost every non-alphanumeric)
  const head = Buffer.alloc(64 * 1024)
  const fd = openSync(best.file, "r")
  const n = readSync(fd, head, 0, head.length, 0)
  closeSync(fd)
  const cwd = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(head.subarray(0, n).toString("utf8"))?.[1]
  return cwd ? { id: best.id, cwd: JSON.parse(`"${cwd}"`) as string } : null
}

/** Makes the outside session `id` the raea chat `conn`: its history written as the chat's, its session kept for the hub
 *  under `key` (hub.ts keptKey: the agent and the folder it runs in). A chat raea has already taken up is left as it is. */
export function adopt(o: { id?: unknown; cwd?: unknown; conn?: unknown; key?: unknown }, dir?: string): { at?: number; earlier?: boolean; continued?: boolean; open: boolean } {
  const file = transcript(o.id, o.cwd, dir)
  if (typeof o.key !== "string" || !o.key) throw new Error("adopting a session needs the key its chat's agent runs under")
  const open = outsideOpen(o.id as string, dir)
  // the chat has a session of raea's already: what raea said there is kept, nothing is written over it
  if (existsSync(agentFile(o.conn)) && !mirroring(o.conn)) return { continued: true, open }
  const { updates, at, earlier } = readChat(file)
  mkdirSync(path.dirname(sessionFile(o.conn)), { recursive: true })
  writeFileSync(sessionFile(o.conn), updates.map((u) => `${JSON.stringify(u)}\n`).join(""))
  writeFileSync(agentFile(o.conn), JSON.stringify({ key: o.key, session: o.id, mirror: true, at: new Date().toISOString() }))
  return { at, earlier, open }
}

/** What the outside session has said since byte `from`, while the chat still follows it; `continued` once raea has
 *  taken it up (then nothing more is read), and whether its terminal still has it open. */
export function follow(o: { id?: unknown; cwd?: unknown; conn?: unknown; from?: unknown }, dir?: string): { updates: SessionUpdate[]; at: number; open: boolean; continued?: boolean } {
  const file = transcript(o.id, o.cwd, dir)
  const from = typeof o.from === "number" && o.from > 0 ? o.from : statSync(file).size
  if (!mirroring(o.conn)) return { updates: [], at: from, open: outsideOpen(o.id as string, dir), continued: true }
  const { updates, at } = readChat(file, from)
  return { updates, at, open: outsideOpen(o.id as string, dir) }
}
