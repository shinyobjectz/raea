// What runs in a chat, from the agent's own word (Shane 11-16: the composer said "39 running" when nothing was, and
// "it should also recognize over acp if subagents are attached to that agent session"): the bridge declares the AIR
// extension (probe.ts INIT) and passes on Claude's adapter's async_task_* and subagent_* updates, which the SDK's schema
// would drop, while a subagent's own session stays out of the chat. air-agent.ts writes them as the adapter does.
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { SessionUpdate } from "../../src/acp/protocol.ts"
import { Bridge } from "./bridge.ts"

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "raea-air-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const open = () => Bridge.open({ spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "air-agent.ts")] }, cwd: path.join(dir, "work"), tools: async () => ({}) })
const updates = (b: Bridge) => b.events.flatMap((e) => (e.kind === "update" ? [e.update as unknown as SessionUpdate] : []))

describe("what the agent says it runs", () => {
  it("a background shell until it says it ended, and a subagent while it runs, from the agent's session alone", async () => {
    const b = await open()
    await b.prompt([{ type: "text", text: "build it and check the seams" }])
    const kinds = updates(b).map((u) => u.sessionUpdate)
    expect(kinds).toContain("async_task_spawned")
    expect(kinds).toContain("subagent_spawned")
    expect(kinds).toContain("subagent_state_update")
    // the subagent's own words and calls aren't the chat's
    expect(JSON.stringify(updates(b))).not.toContain("the seams hold")
    expect(JSON.stringify(updates(b))).not.toContain("child-1")
    // the shell is spawned by the agent's word and not yet ended; the subagent has ended
    const said = (want: Record<string, unknown>) => updates(b).some((u) => Object.entries(want).every(([k, v]) => (u as unknown as Record<string, unknown>)[k] === v))
    expect(said({ sessionUpdate: "async_task_spawned", asyncTaskId: "bt1", description: "npm run build" })).toBe(true)
    expect(said({ sessionUpdate: "async_task_state_update", asyncTaskId: "bt1" })).toBe(false)
    expect(said({ sessionUpdate: "subagent_state_update", subagentSessionId: "s-child", state: "completed" })).toBe(true)
    await b.prompt([{ type: "text", text: "end it" }])
    expect(said({ sessionUpdate: "async_task_state_update", asyncTaskId: "bt1", state: "completed" })).toBe(true)
    b.close()
  })
})
