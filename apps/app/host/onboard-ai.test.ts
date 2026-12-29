import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { savedRegion } from "./acp/kimi.ts"
import { stopLogins } from "./acp/login.ts"
import { forgetOpenCodeSignIn } from "./acp/opencode.ts"
import { keys } from "./keys.ts"
import { PRESETS, yourAI, type Connect } from "./onboard-ai.ts"
import { AGENT_ORDER } from "../src/plugins/catalog.ts"

// Your AI against stand-in agents (acp/fixtures/ai-agent.mjs): each way of getting
// one ready, and each failure named by its part.
it("lists the AIs in the catalog's one order, Claude Code first", () => expect(PRESETS.map((p) => p.id)).toEqual(AGENT_ORDER.filter((id) => PRESETS.some((p) => p.id === id))))

const AGENT = path.join(import.meta.dirname, "acp/fixtures/ai-agent.mjs")
const as = (id: string, mode: string, dir = mkdtempSync(path.join(os.tmpdir(), "ai-agent-"))) => {
  process.env[`RAEA_AGENT_CMD_${id.toUpperCase().replace(/-/g, "_")}`] = JSON.stringify([process.execPath, AGENT, dir, mode])
  return dir
}
const until = async (c: () => Connect, done: (c: Connect) => boolean) => {
  while (!done(c())) await new Promise((ok) => setTimeout(ok, 50))
  return c()
}

afterEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("RAEA_AGENT_CMD_")) delete process.env[k]
  stopLogins()
  forgetOpenCodeSignIn()
})

describe("Your AI", () => {
  it("connects a signed-in agent after it answers the handshake", async () => {
    // every preset a stand-in, so finding them never starts one of this computer's own
    for (const id of ["codex-acp", "kimi", "gemini"]) as(id, "ready")
    as("claude-acp", "ready")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    const found = (await ai.find()).agents.find((a) => a.id === "claude-acp")
    expect(found).toMatchObject({ found: true, probe: { state: "ready", name: "Stand-in AI" } })
    ai.connect("claude-acp")
    const c = await until(() => ai.status("claude-acp"), (c) => c.phase === "ready" || c.phase === "failed")
    expect(c).toMatchObject({ phase: "ready", name: "Stand-in AI" })
    expect(c.seconds).toBeGreaterThanOrEqual(1)
  })

  it("finds OpenCode on this Mac with no OpenRouter key, and connects it on its own sign-in without starting OpenRouter's", async () => {
    as("opencode", "opencode-go")
    for (const id of ["claude-acp", "codex-acp", "kimi", "gemini"]) as(id, "ready")
    let asked = 0
    const signIn = (async () => (asked++, { url: "https://openrouter.example/auth", expires: Date.now() + 10_000, done: Promise.resolve("sk-or-v1-unused"), cancel: () => {} })) as never
    const k = keys(new Map())
    const ai = yourAI({ keys: k, timeout: 10_000, signIn })
    expect((await ai.find()).agents.find((a) => a.id === "opencode")).toMatchObject({ label: "OpenCode", found: true, probe: { state: "ready", models: { current: "opencode-go/gemini-4-argon" } } })
    ai.connect("opencode")
    expect(await until(() => ai.status("opencode"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
    expect(asked).toBe(0)
    expect(await k.get("openrouter")).toBeNull()
  })

  it("starts OpenRouter's sign-in for OpenCode only when OpenCode has no sign-in of its own and no OpenRouter key is kept", async () => {
    as("opencode", "opencode")
    for (const id of ["claude-acp", "codex-acp", "kimi", "gemini"]) as(id, "ready")
    let asked = 0
    const key = "sk-or-v1-" + "b".repeat(32)
    const signIn = (async () => (asked++, { url: "https://openrouter.example/auth?x=1", expires: Date.now() + 10_000, done: Promise.resolve(key), cancel: () => {} })) as never
    const k = keys(new Map())
    const ai = yourAI({ keys: k, timeout: 10_000, signIn })
    expect((await ai.find()).agents.find((a) => a.id === "opencode")).toMatchObject({ label: "OpenCode", found: true, probe: { state: "ready" } })
    ai.connect("opencode")
    expect(await until(() => ai.status("opencode"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
    expect(asked).toBe(1)
    expect(await k.get("openrouter")).toBe(key)
  })

  it("says the agent's own words when its first answer fails: its plan used up, not \"Internal error\"", async () => {
    as("codex-acp", "quota")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("codex-acp")
    const c = await until(() => ai.status("codex-acp"), (r) => r.phase === "failed" || r.phase === "ready")
    expect(c).toMatchObject({ phase: "failed", part: "answer", error: "Quota exceeded. Check your plan and billing details." })
  })

  it("shows a terminal login's code, then connects once it's entered", async () => {
    const dir = as("kimi", "terminal")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("kimi")
    const waiting = await until(() => ai.status("kimi"), (c) => c.phase === "login" || c.phase === "failed")
    expect(waiting).toMatchObject({ phase: "login", login: { code: "WXYZ-9876", url: "https://login.example/device?user_code=WXYZ-9876" } })
    writeFileSync(path.join(dir, "entered"), "")
    expect(await until(() => ai.status("kimi"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
  })

  it("asks for a key when that's the only way in, and connects with one", async () => {
    as("codex-acp", "keyed")
    const k = keys(new Map())
    const ai = yourAI({ keys: k, timeout: 10_000 })
    ai.connect("codex-acp")
    expect(await until(() => ai.status("codex-acp"), (c) => c.phase === "failed" || c.phase === "ready")).toMatchObject({ phase: "failed", part: "login", needsKey: "openai" })
    await expect(ai.key("openai", "not a key")).rejects.toThrow(/doesn't look like an API key/)
    await ai.key("openai", "sk-proj-abcdefghijklmnop1234")
    ai.connect("codex-acp")
    expect(await until(() => ai.status("codex-acp"), (c) => c.phase === "failed" || c.phase === "ready")).toMatchObject({ phase: "ready" })
  })

  it("signs in to Google's AI (Antigravity) with Google in the browser, or with a Google key from Your AI and no page", async () => {
    // Gemini CLI's own Login with Google is refused for personal accounts since 2026-06-18 (bug_62ba129f)
    const dir = as("gemini", "google")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("gemini")
    expect(await until(() => ai.status("gemini"), (c) => c.phase === "login" || c.phase === "failed")).toMatchObject({ phase: "login", browser: true })
    writeFileSync(path.join(dir, "entered"), "")
    expect(await until(() => ai.status("gemini"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
    expect(readFileSync(path.join(dir, "credentials"), "utf8")).toBe("ok")

    // a key: its untagged method is Google's, picked at setup and again when the handshake's chat opens
    as("gemini", "google")
    const k = keys(new Map())
    await k.set("google", "AIzaSyabcdefghijklmnop1234")
    const keyed = yourAI({ keys: k, timeout: 10_000 })
    keyed.connect("gemini")
    expect(await until(() => keyed.status("gemini"), (c) => c.phase === "ready" || c.phase === "failed" || c.phase === "login")).toMatchObject({ phase: "ready" })
  })

  // off a Mac the agent's last words can arrive after its exit, and the page shows "ACP connection closed" (B079)
  it.skipIf(process.platform !== "darwin")("names the part that failed: one that won't start, and one that answers something else", async () => {
    process.env.RAEA_AGENT_CMD_GEMINI = JSON.stringify(["/bin/sh", "-c", "echo 'gemini: settings.json is not valid JSON' >&2; exit 3"])
    as("claude-acp", "chatty")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("gemini")
    ai.connect("claude-acp")
    expect(await until(() => ai.status("gemini"), (c) => c.phase === "failed")).toMatchObject({ part: "start", error: "gemini: settings.json is not valid JSON" })
    expect(await until(() => ai.status("claude-acp"), (c) => c.phase === "failed" || c.phase === "ready")).toMatchObject({ phase: "failed", part: "answer", error: 'it answered "Hello! How can I help you today?"' })
  })
})

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// A signed-out Claude (B3, 11-14): the stand-in behaves as claude-agent-acp 0.107 does ("claude": a session opens
// while signed out; "expired": auth/status still says signed in), and lists its login only to a client that can run it.
describe("Your AI, Claude signed out", () => {
  it("finds it needing its sign-in, runs its login (its page, a code pasted back), then asks the test question", async () => {
    for (const id of ["codex-acp", "kimi", "gemini"]) as(id, "ready")
    as("claude-acp", "claude")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    expect((await ai.find()).agents.find((a) => a.id === "claude-acp")).toMatchObject({ found: true, probe: { state: "login" } })
    ai.connect("claude-acp")
    const waiting = await until(() => ai.status("claude-acp"), (c) => (c.phase === "login" && !!c.login?.paste) || c.phase === "failed")
    expect(waiting).toMatchObject({ phase: "login", login: { url: "https://claude.example/oauth/authorize?code=true&state=s", opened: true, paste: true } })
    ai.code("claude-acp", "pasted-code")
    expect(await until(() => ai.status("claude-acp"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
  })

  it("whose login ran out (the test question fails with auth_required) gets its login, then the question again", async () => {
    as("claude-acp", "expired")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("claude-acp")
    expect(await until(() => ai.status("claude-acp"), (c) => (c.phase === "login" && !!c.login?.paste) || c.phase === "failed" || c.phase === "ready")).toMatchObject({ phase: "login", login: { paste: true } })
    ai.code("claude-acp", "pasted-code")
    expect(await until(() => ai.status("claude-acp"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
  })
})

// Kimi's two account systems (B2, 11-14), with the stand-in Kimi Code (acp/fixtures/kimi-code/bin/kimi) in a home of
// its own and the person's pick in an app-prefs file of the test's.
describe("Your AI, Kimi's account system", () => {
  const KIMI = path.join(import.meta.dirname, "acp/fixtures/kimi-code/bin/kimi")
  const saved = { prefs: process.env.RAEA_APP_PREFS, home: process.env.KIMI_CODE_HOME }
  let home = ""
  beforeEach(() => {
    home = mkdtempSync(path.join(os.tmpdir(), "raea-acp-kimi-home-"))
    process.env.KIMI_CODE_HOME = home
    process.env.RAEA_APP_PREFS = path.join(home, "app-prefs.json")
    process.env.RAEA_AGENT_CMD_KIMI = JSON.stringify([KIMI, "acp"])
  })
  afterEach(() => {
    for (const [k, v] of [["RAEA_APP_PREFS", saved.prefs], ["KIMI_CODE_HOME", saved.home]] as const) if (v === undefined) delete process.env[k]
    else process.env[k] = v
  })
  const logins = () => readFileSync(path.join(home, "logins.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; region: string; pid: number })

  it("signs in where the person picked, keeps the pick, and switching while it waits takes at once", async () => {
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("kimi", undefined, "mainland-cn")
    const cn = await until(() => ai.status("kimi"), (c) => c.phase === "login" || c.phase === "failed")
    expect(cn).toMatchObject({ phase: "login", region: "mainland-cn", login: { code: "CNCN-1357", url: "https://www.kimi.com/code/authorize_device?user_code=CNCN-1357" } })
    expect(savedRegion()).toBe("mainland-cn")
    // the other system, asked while the first waits: that login stops and one at kimi.ai starts
    ai.connect("kimi", undefined, "global")
    const intl = await until(() => ai.status("kimi"), (c) => (c.phase === "login" && c.region === "global") || c.phase === "failed")
    expect(intl).toMatchObject({ phase: "login", region: "global", login: { code: "INTL-2468" } })
    expect(logins().map((l) => l.args)).toEqual([["login", "--region", "mainland-cn"], ["login", "--region", "global"]])
    await expect.poll(() => alive(logins()[0].pid)).toBe(false)
    // the same pick again while it waits: the same run
    expect(ai.connect("kimi", undefined, "global")).toBe(ai.status("kimi"))
    writeFileSync(path.join(home, "entered"), "")
    expect(await until(() => ai.status("kimi"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
  })

  it("Back stops the login; connecting again with no pick (Plugins, Try again) signs in at the person's pick", async () => {
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    ai.connect("kimi", undefined, "mainland-cn")
    await until(() => ai.status("kimi"), (c) => c.phase === "login" || c.phase === "failed")
    expect(ai.cancel("kimi")).toEqual({ ok: true })
    expect(ai.status("kimi")).toMatchObject({ phase: "failed", error: "not started" })
    await expect.poll(() => alive(logins()[0].pid)).toBe(false)
    ai.connect("kimi")
    expect(await until(() => ai.status("kimi"), (c) => c.phase === "login" || c.phase === "failed")).toMatchObject({ phase: "login", region: "mainland-cn", login: { code: "CNCN-1357" } })
    expect(ai.region()).toEqual({ region: "mainland-cn", why: "saved" })
    ai.cancel("kimi")
  })

  it("keeps a Kimi signed in at kimi.ai there when its login runs again, though its marker says mainland-cn", async () => {
    writeFileSync(path.join(home, "region"), "mainland-cn\n")
    writeFileSync(path.join(home, "config.toml"), `[providers."managed:kimi-code"]\nbase_url = "https://api.kimi.ai/coding/v1"\n\n[providers."managed:kimi-code".oauth]\nkey = "oauth/kimi-code"\noauth_host = "https://auth.kimi.ai"\n`)
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    expect(ai.region()).toEqual({ region: "global", why: "pinned" })
    ai.connect("kimi")
    expect(await until(() => ai.status("kimi"), (c) => c.phase === "login" || c.phase === "failed")).toMatchObject({ phase: "login", region: "global", login: { code: "INTL-2468" } })
    ai.cancel("kimi")
  })
})

// ChatGPT's and Gemini's sign-in is their own page in the browser, which raea can't open again: Start again stops the
// agent waiting on it, and a new one opens a new page.
describe("Your AI, a sign-in in the browser", () => {
  it("can be started again", async () => {
    const dir = as("codex-acp", "browser")
    const ai = yourAI({ keys: keys(new Map()), timeout: 10_000 })
    const waiting = () => until(() => ai.status("codex-acp"), (c) => (c.phase === "login" && !!c.browser && existsSync(path.join(dir, "authenticating"))) || c.phase === "failed")
    ai.connect("codex-acp")
    expect(await waiting()).toMatchObject({ phase: "login", browser: true })
    const first = Number(readFileSync(path.join(dir, "authenticating"), "utf8"))
    rmSync(path.join(dir, "authenticating"))
    ai.cancel("codex-acp")
    await expect.poll(() => alive(first)).toBe(false)
    ai.connect("codex-acp")
    expect(await waiting()).toMatchObject({ phase: "login", browser: true })
    expect(Number(readFileSync(path.join(dir, "authenticating"), "utf8"))).not.toBe(first)
    writeFileSync(path.join(dir, "entered"), "")
    expect(await until(() => ai.status("codex-acp"), (c) => c.phase === "ready" || c.phase === "failed")).toMatchObject({ phase: "ready" })
  })
})
