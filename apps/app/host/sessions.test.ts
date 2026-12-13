import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { readBrief, saveBrief } from "./feed-items.ts"
import { appendSession, readSession, sessionFile } from "./sessions.ts"

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-sessions-"))
  process.env.RAEA_SESSIONS_DIR = path.join(dir, "sessions")
})
afterEach(() => {
  delete process.env.RAEA_SESSIONS_DIR
  rmSync(dir, { recursive: true, force: true })
})

test("a session's updates are kept in order and read back, a cut-off line skipped (Shane 11-09: everything the agent does, saved)", () => {
  const u = (text: string) => ({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } })
  expect(readSession("c-p-kimi-w-default-p-ides-mw3abc")).toEqual({ updates: [], before: 0, more: false })
  appendSession("c-p-kimi-w-default-p-ides-mw3abc", [{ sessionUpdate: "user_message_chunk", content: { type: "text", text: "cut a teaser" } }, u("On it.")])
  appendSession("c-p-kimi-w-default-p-ides-mw3abc", [{ sessionUpdate: "tool_call", toolCallId: "t1", title: "feed_post Teaser" }])
  appendFileSync(sessionFile("c-p-kimi-w-default-p-ides-mw3abc"), '{"sessionUpdate":"agent_mess')
  const { updates } = readSession("c-p-kimi-w-default-p-ides-mw3abc")
  expect(updates.map((x) => (x as { sessionUpdate: string }).sessionUpdate)).toEqual(["user_message_chunk", "agent_message_chunk", "tool_call"])
  expect(readSession("c-p-kimi-w-default-p-ides-mw3abc", { turns: 1 })).toMatchObject({ before: 0, more: false })
})

const C = "c-p-claude-acp-w-default-p-goose-mw9xyz"
const said = (text: string, message?: string) => ({ sessionUpdate: "user_message_chunk", content: { type: "text", text, ...(message ? { _meta: { raea: { message } } } : {}) } })
const reply = (text: string) => ({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } })
const call = (id: string) => ({ sessionUpdate: "tool_call", toolCallId: id, title: `look ${id}` })
const textOf = (us: unknown[]) => us.flatMap((u) => ((u as { sessionUpdate: string }).sessionUpdate === "user_message_chunk" ? [(u as { content: { text: string } }).content.text] : []))
/** n of the person's turns, each answered with a reply and a tool call */
const sittings = (n: number, from = 0) => Array.from({ length: n }, (_, i) => [said(`ask ${from + i}`), reply(`answer ${from + i}`), call(`t${from + i}`)]).flat()

test("a long session is read from its end a stretch of the person's turns at a time, each stretch going on from the last (11-16)", () => {
  appendSession(C, sittings(30))
  const last = readSession(C)
  expect(textOf(last.updates)).toEqual(Array.from({ length: 12 }, (_, i) => `ask ${18 + i}`))
  expect(last.updates).toHaveLength(36)
  expect(last.more).toBe(true)
  const mid = readSession(C, { before: last.before })
  expect(textOf(mid.updates)).toEqual(Array.from({ length: 12 }, (_, i) => `ask ${6 + i}`))
  const first = readSession(C, { before: mid.before })
  expect(textOf(first.updates)).toEqual(Array.from({ length: 6 }, (_, i) => `ask ${i}`))
  expect(first).toMatchObject({ before: 0, more: false })
  // together, the whole session in order, nothing twice
  expect([...first.updates, ...mid.updates, ...last.updates].map((u) => (u as { toolCallId?: string; content?: { text: string } }).toolCallId ?? (u as { content: { text: string } }).content.text)).toEqual(
    sittings(30).map((u) => (u as { toolCallId?: string }).toolCallId ?? (u as { content: { text: string } }).content.text),
  )
})

test("a stretch holds fewer of the person's turns when they're long, and a turn too long for one read is cut between updates", () => {
  // the agent's own words aren't cut: three turns of 600,000 characters are a read's worth
  appendSession(C, Array.from({ length: 6 }, (_, i) => [said(`ask ${i}`), reply("x".repeat(600_000))]).flat())
  expect(textOf(readSession(C).updates)).toEqual(["ask 3", "ask 4", "ask 5"])
  // one turn with ten of them is read four at a time
  appendSession(C, [said("one long ask"), ...Array.from({ length: 10 }, () => reply("y".repeat(1_000_000)))])
  const r = readSession(C)
  expect(r.updates.filter((u) => (u as { sessionUpdate: string }).sessionUpdate === "agent_message_chunk")).toHaveLength(4)
  expect(r.more).toBe(true)
})

test("a read from the end carries the session's latest plan and commands from before it, so they don't depend on how far back the chat has read", () => {
  appendSession(C, [{ sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact" }] }, { sessionUpdate: "plan", entries: [{ content: "old" }] }, { sessionUpdate: "plan", entries: [{ content: "cut the dive" }] }, ...sittings(20)])
  const r = readSession(C)
  expect(r.updates.slice(0, 2)).toMatchObject([{ sessionUpdate: "available_commands_update" }, { sessionUpdate: "plan", entries: [{ content: "cut the dive" }] }])
  expect(textOf(r.updates)).toHaveLength(12)
  // a read further back gives just its stretch
  expect(readSession(C, { before: r.before }).updates.filter((u) => (u as { sessionUpdate: string }).sessionUpdate === "plan")).toHaveLength(2)
})

test("a read with a feed message's id goes back as far as the turn it went out in", () => {
  appendSession(C, [...sittings(3), said("the note on the dive", "m-dive"), reply("done"), ...sittings(30, 3)])
  const r = readSession(C)
  expect(textOf(r.updates)).not.toContain("the note on the dive")
  const back = readSession(C, { before: r.before, until: "m-dive" })
  expect(textOf(back.updates)[0]).toBe("the note on the dive")
  expect(back.more).toBe(true)
})

test("what a tool gave is read back light: its pictures without their data, its long text cut; the file keeps it all (11-16: a 257 MB chat)", () => {
  const shot = "iVBOR".repeat(100_000)
  appendSession(C, [
    said("look at it"),
    call("t1"),
    { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", rawOutput: [{ type: "image", data: shot, mimeType: "image/png" }], content: [{ type: "content", content: { type: "image", data: shot, mimeType: "image/png" } }] },
    { sessionUpdate: "tool_call_update", toolCallId: "t2", status: "completed", rawOutput: "z".repeat(40_000) },
    // as Claude's adapter sends a Read's: the tool's whole response beside the update
    { sessionUpdate: "tool_call_update", toolCallId: "t3", _meta: { claudeCode: { toolName: "Read", toolResponse: { type: "image", file: { base64: shot, type: "image/png", dimensions: { w: 1 } } } } } },
    reply("w".repeat(40_000)),
  ])
  const [, , pic, long, read, words] = readSession(C).updates as Record<string, unknown>[]
  expect(read._meta).toEqual({ claudeCode: { toolName: "Read", toolResponse: { type: "image", file: { base64: "", omitted: shot.length, type: "image/png", dimensions: { w: 1 } } } } })
  expect(pic.rawOutput).toEqual([{ type: "image", data: "", mimeType: "image/png", omitted: shot.length }])
  expect(pic.content).toEqual([{ type: "content", content: { type: "image", data: "", mimeType: "image/png", omitted: shot.length } }])
  expect(String(long.rawOutput)).toMatch(/^z{16000}\n… \(24,000 more characters, kept on this Mac\)$/)
  expect((words.content as { text: string }).text).toHaveLength(40_000)
  expect(readFileSync(sessionFile(C), "utf8")).toContain(shot)
})

test("each update is kept with when it was, unless it says already", () => {
  appendSession(C, [said("now"), { ...reply("then"), keptAt: 1_000 }])
  const [a, b] = readSession(C).updates as { keptAt: number }[]
  expect(Math.abs(a.keptAt - Date.now())).toBeLessThan(60_000)
  expect(b.keptAt).toBe(1_000)
})

test("a session id is a file name and nothing else", () => {
  for (const bad of ["../x", "a/b", "", ".hidden", 7]) expect(() => sessionFile(bad)).toThrow(/not a session id/)
})

test("a project's brief (its board's tasks) is kept and read back whole", () => {
  const project = path.join(dir, "p")
  expect(readBrief(project)).toEqual({ text: null })
  saveBrief(project, "# P\n\n## Tasks\n- [ ] cut a 6 s teaser\n")
  expect(readBrief(project).text).toContain("- [ ] cut a 6 s teaser")
  expect(() => saveBrief(project, 3)).toThrow(/text/)
})
