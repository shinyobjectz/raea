// A conversation opened again takes up the agent's own session (Shane 11-09: "make sure conversation history is
// restored"): the agent remembers what was said itself, rather than starting over. resume-agent.ts keeps its sessions
// in a file between runs, as Kimi and Claude do, and offers session/resume, session/load or neither.
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Bridge, type BridgeEvent } from "./bridge.ts"
import { keepAgentSession, keptAgentSession } from "../sessions.ts"

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "raea-resume-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const open = (by: string, resume?: string, fork?: boolean) =>
  Bridge.open({
    spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "resume-agent.ts")], env: { RESUME_STORE: path.join(dir, "kept.json"), RESUME_BY: by } },
    cwd: path.join(dir, "work"),
    tools: async () => ({}),
    resume,
    fork,
  })

/** One turn; what the agent answered, and every event the turn gave. */
async function turn(b: Bridge, text: string) {
  const events: BridgeEvent[] = []
  const off = b.subscribe((e) => events.push(e))
  await b.prompt([{ type: "text", text }])
  off()
  const said = events.flatMap((e) => (e.kind === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text" ? [e.update.content.text] : []))
  return { said: said.join(""), events }
}

describe("taking up the agent's session", () => {
  it("session/resume: the second open is the same session, and the agent counts on from the first", async () => {
    const a = await open("resume")
    expect(a.resumed).toBe(false)
    expect((await turn(a, "cut a teaser")).said).toBe(`turn 1 of ${a.session} on alpha`)
    a.close()
    const b = await open("resume", a.session)
    expect(b.resumed).toBe(true)
    expect(b.session).toBe(a.session)
    expect(b.events.find((e) => e.kind === "ready")).toMatchObject({ resumed: true, session: a.session })
    expect((await turn(b, "and a still")).said).toBe(`turn 2 of ${a.session} on alpha`)
    b.close()
  })

  it("session/load: the history it replays isn't shown again (the page has it); the next turn carries on", async () => {
    const a = await open("load")
    await turn(a, "cut a teaser")
    a.close()
    const b = await open("load", a.session)
    expect(b.resumed).toBe(true)
    expect(b.events.filter((e) => e.kind === "update")).toEqual([])
    expect((await turn(b, "and a still")).said).toBe(`turn 2 of ${a.session} on alpha`)
    b.close()
  })

  it("session/fork for one another program still has open (an outside session, outside-chat.ts): a copy that remembers it, the other left as it was", async () => {
    const a = await open("fork")
    await turn(a, "cut a teaser")
    a.close()
    const b = await open("fork", a.session, true)
    expect(b.resumed).toBe(true)
    expect(b.session).not.toBe(a.session)
    expect((await turn(b, "and a still")).said).toBe(`turn 2 of ${b.session} on alpha`)
    b.close()
    // the original carries on from its own one turn
    const c = await open("fork", a.session)
    expect(c.session).toBe(a.session)
    expect((await turn(c, "and a poster")).said).toBe(`turn 2 of ${a.session} on alpha`)
    c.close()
  })

  it("a session the agent no longer has: a new one, and the page is told", async () => {
    const b = await open("resume", "s-gone")
    expect(b.resumed).toBe(false)
    expect(b.session).not.toBe("s-gone")
    expect(b.events.find((e) => e.kind === "notice")).toMatchObject({ text: expect.stringContaining("couldn't be taken up") })
    expect((await turn(b, "hello")).said).toBe(`turn 1 of ${b.session} on alpha`)
    b.close()
  })

  it("an agent with no way to take a session up starts a new one, quietly", async () => {
    const a = await open("none")
    a.close()
    const b = await open("none", a.session)
    expect(b.resumed).toBe(false)
    expect(b.session).not.toBe(a.session)
    expect(b.events.some((e) => e.kind === "notice")).toBe(false)
    b.close()
  })
})

describe("the kept agent session (host/sessions.ts)", () => {
  it("is the conversation's, for the same agent in the same folder only", () => {
    process.env.RAEA_SESSIONS_DIR = path.join(dir, "sessions")
    try {
      const key = JSON.stringify(["kimi", [], "/work/p-ides"])
      expect(keptAgentSession("c-p-kimi-p-ides", key)).toBeUndefined()
      keepAgentSession("c-p-kimi-p-ides", key, "s-7")
      expect(keptAgentSession("c-p-kimi-p-ides", key)).toBe("s-7")
      expect(keptAgentSession("c-p-kimi-p-ides", JSON.stringify(["claude-acp", [], "/work/p-ides"]))).toBeUndefined()
      expect(keptAgentSession("c-p-kimi-p-reel", key)).toBeUndefined()
      expect(keptAgentSession("../x", key)).toBeUndefined()
    } finally {
      delete process.env.RAEA_SESSIONS_DIR
    }
  })
})
