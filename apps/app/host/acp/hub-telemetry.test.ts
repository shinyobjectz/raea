import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest"
import * as telemetry from "../telemetry.ts"
import { act, closeAll, open } from "./hub.ts"

// docs/telemetry.feature TM1, TM2, TM4 through the hub: a turn is sent with its AI's kind (never the agent's id, which
// names its workspace and project) and how it ended (bridge.prompt's stop reason, which a turn that worked lost until
// 0.1.9), and an AI that won't start for a chat is an agent_setup with why: the 0.1.7 Windows crash, npx missing.

const FIXTURE = path.join(import.meta.dirname, "fixtures/crash-agent.mjs")
let dir = ""
let saved: Record<string, string | undefined> = {}
const sent: { events: { name: string; data?: Record<string, unknown> }[] }[] = []
beforeAll(() => {
  saved = { RAEA_KEYS_KEYCHAIN: process.env.RAEA_KEYS_KEYCHAIN, RAEA_SESSIONS_DIR: process.env.RAEA_SESSIONS_DIR, RAEA_APP_PREFS: process.env.RAEA_APP_PREFS }
  process.env.RAEA_KEYS_KEYCHAIN = "raea-test-no-keys"
  dir = mkdtempSync(path.join(os.tmpdir(), "raea-hub-tm-"))
  process.env.RAEA_SESSIONS_DIR = path.join(dir, "sessions")
  process.env.RAEA_APP_PREFS = path.join(dir, "app-prefs.json")
  vi.stubEnv("RAEA_TELEMETRY", "1")
  vi.stubEnv("HOME", dir)
  const real = globalThis.fetch
  vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
    if (typeof u === "string" && u.includes("/v1/usage")) return sent.push(JSON.parse(String(init?.body))), new Response(JSON.stringify({ kept: 1 }))
    if (typeof u === "string" && u.endsWith("/v1/onboarding")) return new Response(JSON.stringify({ state: { answers: { share_usage: true } } }))
    return real(u, init)
  })
  telemetry.start({ token: async () => "tok" })
  telemetry.setShared({ usage: true, crashes: true })
})
afterAll(() => {
  Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v)))
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})
afterEach(() => closeAll())
const events = (name: string) => sent.flatMap((s) => s.events).filter((e) => e.name === name)
const text = (t: string) => [{ type: "text" as const, text: t }]

test("a turn is sent with its AI's kind and how it ended, never the agent's id", { timeout: 30_000 }, async () => {
  // the agent's command named as Claude's adapter is, so its kind is claude (the fixture runs under Node)
  const bin = path.join(dir, "bin")
  mkdirSync(bin, { recursive: true })
  symlinkSync(process.execPath, path.join(bin, "claude-code-acp"))
  const agent = "c-p-claude-acp-ws_1a2b3c4d-p-new-tiktok-hq-mwmsdh3r"
  await open(agent, "p-new-tiktok-hq", { command: path.join(bin, "claude-code-acp"), args: [FIXTURE, dir], cwd: path.join(dir, "work") })
  await act({ op: "prompt", agent, prompt: text("Warm up") })
  await vi.waitFor(async () => (await telemetry.flush(), expect(events("agent_turn")).toHaveLength(1)), { timeout: 10_000 })
  expect(events("agent_turn")[0].data).toMatchObject({ agent: "claude", stop: "end_turn" })
  expect(JSON.stringify(sent)).not.toMatch(/tiktok|ws_1a2b3c4d|p-new/)
  expect(events("milestone").map((e) => e.data!.name)).toContain("first_turn_ok")
})

test("an AI that won't start for a chat is an agent_setup saying why: npx missing is no_node", { timeout: 30_000 }, async () => {
  await expect(act({ op: "open", agent: "c-hub-npx", project: "p-hub", launch: { command: path.join(dir, "no-such", "npx"), args: [], cwd: path.join(dir, "work") } })).rejects.toThrow(/ENOENT/)
  await telemetry.flush()
  expect(events("agent_setup").at(-1)?.data).toMatchObject({ agent: "other", part: "start", result: "no_node", error: "spawn_enoent", command: "npx" })
})
