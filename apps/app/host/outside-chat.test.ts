// host/outside-chat.ts: a session started outside raea read as a raea chat, made one of raea's chats, and followed
// until raea takes it up (docs/feed-tasks.feature FT3c).
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { adopt, chatUpdates, follow, look, sessionByInbox } from "./outside-chat.ts"
import { keepAgentSession, keptAgent, keptKey, readSession } from "./sessions.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-outside-chat-"))
const cwd = "/Users/me/Studio/internal/projects/stay"
const id = "aaaaaaaa-1111-2222"
const folder = path.join(dir, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
const file = path.join(folder, `${id}.jsonl`)
const said = (content: unknown, more: Record<string, unknown> = {}) => JSON.stringify({ type: "user", message: { role: "user", content }, ...more })
const did = (content: unknown[], more: Record<string, unknown> = {}) => JSON.stringify({ type: "assistant", message: { role: "assistant", content }, ...more })
const lines = [
  said("<command-name>/goal</command-name>"),
  said("A hook's note", { isMeta: true }),
  said("Light the oil door"),
  did([{ type: "thinking", thinking: "Blocking first." }, { type: "text", text: "Blocking the door first." }]),
  did([{ type: "tool_use", id: "t1", name: "Edit", input: { file_path: "/x/door.tsx", old_string: "a", new_string: "b" } }]),
  said([{ type: "tool_result", tool_use_id: "t1", content: "The file was updated" }]),
  did([{ type: "tool_use", id: "t2", name: "TodoWrite", input: { todos: [{ content: "Block it", status: "completed" }, { content: "Light it", status: "in_progress" }] } }]),
  said([{ type: "tool_result", tool_use_id: "t2", content: "ok" }]),
  did([{ type: "text", text: "A subagent's words" }], { isSidechain: true }),
  did([{ type: "tool_use", id: "t3", name: "Bash", input: { command: "raea render", description: "Render the take" } }]),
  said([{ type: "tool_result", tool_use_id: "t3", content: [{ type: "text", text: "exit 1" }], is_error: true }]),
  said("This session is being continued from a previous conversation that ran out of context."),
  did([{ type: "text", text: "It failed;" }]),
  did([{ type: "text", text: "trying again." }]),
]

beforeAll(() => {
  process.env.RAEA_SESSIONS_DIR = path.join(dir, "raea-sessions")
  mkdirSync(folder, { recursive: true })
  writeFileSync(file, lines.join("\n") + "\n")
})
afterAll(() => delete process.env.RAEA_SESSIONS_DIR)

describe("a Claude Code transcript as a raea chat", () => {
  it("the person's words, its thinking and replies, each call with its result, an edit as its diff and its plan; nothing the person didn't write, nothing a subagent did", () => {
    const u = chatUpdates(lines)
    expect(u.map((x) => x.sessionUpdate)).toEqual(["user_message_chunk", "agent_thought_chunk", "agent_message_chunk", "tool_call", "tool_call_update", "plan", "tool_call", "tool_call_update", "agent_message_chunk", "agent_message_chunk"])
    expect(u[0]).toEqual({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "Light the oil door" } })
    expect(u[3]).toMatchObject({ toolCallId: "t1", title: "Edit: door.tsx", kind: "edit", status: "in_progress", content: [{ type: "diff", path: "/x/door.tsx", oldText: "a", newText: "b" }], locations: [{ path: "/x/door.tsx" }] })
    expect(u[4]).toMatchObject({ toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: "The file was updated" } }] })
    expect(u[5]).toEqual({ sessionUpdate: "plan", entries: [{ content: "Block it", priority: "medium", status: "completed" }, { content: "Light it", priority: "medium", status: "in_progress" }] })
    expect(u[6]).toMatchObject({ title: "Bash: Render the take", kind: "execute" })
    expect(u[7]).toMatchObject({ toolCallId: "t3", status: "failed" })
    // two blocks in a row from it are one message, a paragraph apart
    expect(u[9]).toEqual({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "\n\ntrying again." } })
  })
})

describe("made one of raea's chats, and followed until raea takes it up", () => {
  const key = keptKey({ registry: "claude-acp", args: [] }, cwd)
  it("adopting writes its history as the chat's and keeps its session for the hub, marked as one the chat only follows", () => {
    const r = adopt({ id, cwd, conn: "c-out-1", key }, dir)
    expect(r).toMatchObject({ open: false, earlier: false })
    expect(readSession("c-out-1").updates).toHaveLength(10)
    expect(keptAgent("c-out-1", key)).toEqual({ session: id, mirror: true })
    // adopted again (the chat opened again): written afresh, not twice
    adopt({ id, cwd, conn: "c-out-1", key }, dir)
    expect(readSession("c-out-1").updates).toHaveLength(10)
  })
  it("following it gives what it said since, from where the last read ended; a line half written waits", () => {
    const { at } = adopt({ id, cwd, conn: "c-out-1", key }, dir)
    appendFileSync(file, `${did([{ type: "text", text: "Rendered." }])}\n${did([{ type: "text", text: "half" }]).slice(0, 20)}`)
    const next = follow({ id, cwd, conn: "c-out-1", from: at }, dir)
    expect(next.updates).toEqual([{ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Rendered." } }])
    expect(follow({ id, cwd, conn: "c-out-1", from: next.at }, dir).updates).toEqual([])
  })
  it("once raea has taken it up (the hub kept its own session), it is raea's: not followed, not written over", () => {
    keepAgentSession("c-out-1", key, "s-forked")
    expect(follow({ id, cwd, conn: "c-out-1", from: 1 }, dir)).toMatchObject({ continued: true, updates: [] })
    expect(adopt({ id, cwd, conn: "c-out-1", key }, dir)).toMatchObject({ continued: true })
    expect(JSON.parse(readFileSync(path.join(dir, "raea-sessions", "c-out-1.agent.json"), "utf8")).session).toBe("s-forked")
  })
  it("refuses what isn't a session on this Mac", () => {
    expect(() => adopt({ id: "../../etc", cwd, conn: "c-out-2", key }, dir)).toThrow("not a Claude Code session id")
    expect(() => adopt({ id: "bbbbbbbb-0000", cwd, conn: "c-out-2", key }, dir)).toThrow("keeps no transcript")
    expect(() => adopt({ id, cwd: "relative/path", conn: "c-out-2", key }, dir)).toThrow("absolute path")
  })
})

describe("looked at from raea without being made one of its chats (the Inbox's connected sessions)", () => {
  it("reads its newest updates and where to read on from, and writes nothing of raea's", () => {
    const own = "cccccccc-3333"
    const t = path.join(folder, `${own}.jsonl`)
    writeFileSync(t, lines.join("\n") + "\n")
    const r = look({ id: own, cwd }, dir)
    expect(r.open).toBe(false)
    expect(r.updates[0]).toEqual({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "Light the oil door" } })
    expect(r.at).toBeGreaterThan(0)
    appendFileSync(t, did([{ type: "text", text: "Lit." }]) + "\n")
    const more = look({ id: own, cwd, from: r.at }, dir)
    expect(more.updates).toEqual([{ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Lit." } }])
    expect(() => look({ id: "../x", cwd }, dir)).toThrow("not a Claude Code session id")
  })
})

describe("a session found by its inbox, open or closed (the review's notes, \"Move this into raea?\")", () => {
  it("its id and the folder it ran in, from its transcript; none for another harness's or one this Mac doesn't keep", () => {
    const own = "dddddddd-4444-5555"
    writeFileSync(path.join(folder, `${own}.jsonl`), JSON.stringify({ type: "user", cwd, message: { role: "user", content: "hi" } }) + "\n")
    expect(sessionByInbox("claude-code-dddddddd", dir)).toEqual({ id: own, cwd })
    expect(sessionByInbox("claude-code-eeeeeeee", dir)).toBeNull()
    expect(sessionByInbox("codex-dddddddd", dir)).toBeNull()
  })
})
