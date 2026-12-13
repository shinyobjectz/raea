import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Bridge, type BridgeEvent } from "./bridge.ts"
import { type Command } from "./login.ts"
import { probe } from "./probe.ts"

// A signed-out Claude (B3, 11-14), against a stand-in that behaves as claude-agent-acp 0.107 does (fixtures/ai-agent.mjs
// "claude" and "expired"): it lists its logins only to a client that says it can run a terminal one, it opens a
// session while signed out, and says so only in auth/status and on a turn.

const AGENT = path.join(import.meta.dirname, "fixtures/ai-agent.mjs")
const claude = (mode: "claude" | "expired" | "ready") => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-claude-"))
  return { dir, spawn: { command: process.execPath, args: [AGENT, dir, mode] } }
}

describe("a signed-out Claude", () => {
  it("reads as needing its login, with its login offered, though a session would open", async () => {
    const { spawn } = claude("claude")
    const p = await probe(spawn, { timeout: 10_000 })
    expect(p.state).toBe("login")
    const methods = (p as { methods: { id: string; _meta?: { "terminal-auth"?: { args: string[] } } }[] }).methods
    expect(methods.map((m) => m.id)).toEqual(["claude-ai-login"])
    expect(methods[0]._meta?.["terminal-auth"]?.args.at(-1)).toBe("claude-login")
  })

  it("reads as ready once signed in", async () => {
    const { dir, spawn } = claude("claude")
    writeFileSync(path.join(dir, "credentials"), "ok")
    expect(await probe(spawn, { timeout: 10_000 })).toMatchObject({ state: "ready", name: "Stand-in AI" })
  })

  it("asks for its login before a chat's first turn, not after it fails", async () => {
    const { dir, spawn } = claude("claude")
    const refused = await Bridge.open({ spawn, cwd: dir, tools: async () => ({}) }).then(
      (b) => (b.close(), undefined),
      (e: { login?: Command }) => e,
    )
    expect(refused?.login?.args.slice(-1)).toEqual(["claude-login"])
  })

  it("whose login ran out mid-session fails the turn and has its login ready for the next open (#111)", async () => {
    const { dir, spawn } = claude("expired")
    const b = await Bridge.open({ spawn, cwd: dir, tools: async () => ({}) })
    const turns: BridgeEvent[] = []
    b.subscribe((e) => e.kind === "turn" && turns.push(e))
    await expect(b.prompt([{ type: "text", text: "hi" }])).rejects.toThrow("Authentication required")
    expect(turns.at(-1)).toMatchObject({ busy: false, login: true })
    expect(b.needsLogin?.args.slice(-1)).toEqual(["claude-login"])
    b.close()
  })
})
