import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import type * as acp from "@agentclientprotocol/sdk"
import { Bridge, authFailed, type BridgeEvent, type Recorded } from "./bridge.ts"
import { codexOnWindows, entryFor, installed, kimiBinary, oldKimiCli, spawnFor, type RegistryAgent } from "./registry.ts"

// The bridge against recorded sessions with real agents (replays/, made by drive.ts --record and fixture.ts), offline:
// replay-agent.ts plays the agent's side back, so each test runs the bridge, the stdio transport and the feed's MCP
// server (feed-mcp.ts) as the live session did. Each replay must give the same updates, permissions, tool calls and
// stop reason as the recording.

const DIR = path.join(import.meta.dirname, "replays")
type Msg = { method?: string; params?: { update?: { sessionUpdate: string }; prompt?: acp.ContentBlock[] }; result?: { stopReason?: string } }

describe("ACP bridge, replayed", () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".jsonl"))) {
    it(file, async () => {
      const rec = readFileSync(path.join(DIR, file), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Recorded)
      const msgs = (dir: "in" | "out") => rec.flatMap((r) => (r.dir === dir ? [r.msg as Msg] : []))
      const tools = rec.flatMap((r) => (r.dir === "tool" ? [r] : []))
      const calls: { name: string; input: unknown }[] = []
      const b = await Bridge.open({
        spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "replay-agent.ts"), path.join(DIR, file)] },
        cwd: path.join(import.meta.dirname, "../../test-results/acp"),
        // the page's answers, as recorded
        tools: async (name, input) => (calls.push({ name, input }), tools[calls.length - 1]?.output),
        permit: (options) => {
          const answered = msgs("out").find((m) => (m as { result?: { outcome?: { optionId?: string } } }).result?.outcome?.optionId)
          return (answered as { result: { outcome: { optionId: string } } } | undefined)?.result.outcome.optionId ?? options[0].optionId
        },
      })
      const events: BridgeEvent[] = []
      b.subscribe((e) => events.push(e))
      const prompt = msgs("out").find((m) => m.method === "session/prompt")!.params!.prompt!
      const stop = await b.prompt(prompt)
      b.close()

      const recordedStop = rec.flatMap((r) => (r.dir === "in" ? [(r.msg as Msg).result?.stopReason] : [])).find(Boolean)
      expect(stop).toBe(recordedStop)
      const kinds = (us: { sessionUpdate: string }[]) => us.map((u) => u.sessionUpdate)
      expect(kinds(events.flatMap((e) => (e.kind === "update" ? [e.update] : [])))).toEqual(kinds(msgs("in").flatMap((m) => (m.method === "session/update" ? [m.params!.update!] : []))))
      expect(events.filter((e) => e.kind === "permission_done")).toHaveLength(msgs("in").filter((m) => m.method === "session/request_permission").length)
      expect(calls).toEqual(tools.map((t) => ({ name: t.name, input: t.input })))
      expect(calls.map((c) => c.name)).toEqual(["feed_brief", "feed_post", "feed_create"])
    }, 30_000)
  }
})

describe("ACP bridge, a replay that diverges", () => {
  it("fails the turn when the client sends what the agent never got", async () => {
    // the recording's prompt renamed: the bridge's session/prompt no longer matches, so the agent stops with exit 2
    const out = path.join(import.meta.dirname, "../../test-results/acp/diverged.jsonl")
    mkdirSync(path.dirname(out), { recursive: true })
    writeFileSync(out, readFileSync(path.join(DIR, "kimi-tools.jsonl"), "utf8").replace('"method":"session/prompt"', '"method":"session/other"'))
    const b = await Bridge.open({ spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "replay-agent.ts"), out] }, cwd: path.dirname(out), tools: async () => "" })
    const exit = new Promise<BridgeEvent>((ok) => b.subscribe((e) => e.kind === "exit" && ok(e)))
    void b.prompt([{ type: "text", text: "hi" }]).catch(() => {})
    const e = (await exit) as Extract<BridgeEvent, { kind: "exit" }>
    expect(e.code).toBe(2)
    expect(e.stderr).toMatch(/got session\/prompt .* recorded session\/other/)
  })
})

it("a turn that fails says the agent's own words: codex-acp's used-up plan, not \"Internal error\"", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ai-agent-"))
  const b = await Bridge.open({ spawn: { command: process.execPath, args: [path.join(import.meta.dirname, "fixtures/ai-agent.mjs"), dir, "quota"] }, cwd: dir, tools: async () => "" })
  const said: string[] = []
  b.subscribe((e) => e.kind === "turn" && e.error && said.push(e.error))
  await expect(b.prompt([{ type: "text", text: "hi" }])).rejects.toThrow()
  expect(said).toEqual(["Quota exceeded. Check your plan and billing details."])
  await b.close()
})

describe("registry launch", () => {
  const kimi: RegistryAgent = { id: "kimi", name: "Kimi", version: "1", distribution: { binary: { "darwin-aarch64": { archive: "https://x/kimi.tar.gz", cmd: "./kimi", args: ["acp"] }, "linux-x86_64": { archive: "https://x/k.tgz", cmd: "./kimi", args: ["acp"] } } } }
  const claude: RegistryAgent = { id: "claude-acp", name: "Claude Agent", version: "1", distribution: { npx: { package: "@agentclientprotocol/claude-agent-acp@0.97.0" } } }
  // npx's own install, which these leave out (npx.test.ts runs it)
  it("runs Google's AI as Antigravity, which replaced Gemini CLI for personal accounts; others by their own entry", () => {
    const gemini: RegistryAgent = { id: "gemini", name: "Gemini CLI", version: "1", distribution: { npx: { package: "@google/gemini-cli@1", args: ["--acp"] } } }
    const agy: RegistryAgent = { id: "antigravity-acp", name: "Google Antigravity", version: "1", distribution: { binary: { "darwin-aarch64": { archive: "https://x/agy.zip", cmd: "./agy_acp_server.par" } } } }
    expect(entryFor([gemini, agy, kimi], "gemini")?.id).toBe("antigravity-acp")
    expect(entryFor([gemini, agy, kimi], "kimi")?.id).toBe("kimi")
    expect(entryFor([gemini, kimi], "antigravity-acp")).toBeUndefined()
  })
  const npx = async () => {}
  it("with no Claude Code here, installs it by Anthropic's own script first and runs the adapter on it (0.1.5: a clean Mac's Claude never connected)", async () => {
    if (existsSync("/opt/homebrew/bin/claude") || existsSync("/usr/local/bin/claude")) return
    const asked: string[] = []
    const install = async (id: string) => (asked.push(id), "/nowhere/.local/bin/claude")
    expect(await spawnFor(claude, { home: "/nowhere", PATH: "", install, npx })).toEqual({
      command: "npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp@0.97.0"],
      env: { CLAUDE_CODE_EXECUTABLE: "/nowhere/.local/bin/claude", npm_config_omit: "optional" },
    })
    expect(asked).toEqual(["claude-acp"])
  })
  it("runs Claude's adapter on the Claude already installed (signed in as it is), without fetching another copy", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    writeFileSync(path.join(home, ".local/bin/claude"), "#!/bin/sh\n")
    // a Finder-opened app's bare PATH still finds it
    expect(await spawnFor(claude, { home, PATH: "/usr/bin:/bin", npx })).toEqual({
      command: "npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp@0.97.0"],
      env: { CLAUDE_CODE_EXECUTABLE: path.join(home, ".local/bin/claude"), npm_config_omit: "optional" },
    })
  })
  it("keeps Claude's adapter on the registry's npx version when the registry lists a binary too, whatever adapter is installed", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    mkdirSync(path.join(home, ".local/bin"), { recursive: true })
    // an adapter installed long ago, and the person's claude
    for (const f of ["claude-agent-acp", "claude"]) writeFileSync(path.join(home, ".local/bin", f), "#!/bin/sh\n")
    const both: RegistryAgent = { ...claude, distribution: { ...claude.distribution, binary: { "darwin-aarch64": { archive: "https://x/c.zip", cmd: "./claude-agent-acp" }, "linux-x86_64": { archive: "https://x/c.tgz", cmd: "./claude-agent-acp" } } } }
    const s = await spawnFor(both, { home, PATH: "/usr/bin:/bin", fetchArchive: async () => "fetched", npx })
    expect([s.command, s.args, s.env?.CLAUDE_CODE_EXECUTABLE]).toEqual(["npx", ["-y", "@agentclientprotocol/claude-agent-acp@0.97.0"], path.join(home, ".local/bin/claude")])
  })
  it("uses an installed binary before fetching one", async () => {
    const home = path.join(import.meta.dirname, "replays/home")
    expect(installed("kimi", "./kimi", home, "")).toBe(path.join(home, ".kimi-code/bin/kimi"))
    expect(await spawnFor(kimi, { home, PATH: "", fetchArchive: async () => "fetched" })).toEqual({ command: path.join(home, ".kimi-code/bin/kimi"), args: ["acp"], env: undefined })
  })
  it("gets Kimi Code from Moonshot when nothing is installed, not the registry's 1.x archive (its login has no --region)", async () => {
    if (process.platform === "darwin" && process.arch === "arm64")
      expect(await spawnFor(kimi, { home: "/nowhere", PATH: "", fetchArchive: async () => "/cache/kimi", install: async () => "/nowhere/.kimi-code/bin/kimi" })).toEqual({ command: "/nowhere/.kimi-code/bin/kimi", args: ["acp"], env: undefined })
  })
  it("gets Kimi Code on a platform the registry's Kimi CLI isn't built for (Intel Macs)", async () => {
    const elsewhere: RegistryAgent = { ...kimi, distribution: { binary: { "windows-aarch64": { archive: "https://x/k.zip", cmd: "./kimi.exe", args: ["acp"] } } } }
    expect(await spawnFor(elsewhere, { home: "/nowhere", PATH: "", fetchArchive: async () => "/cache/kimi", install: async () => "/nowhere/.kimi-code/bin/kimi" })).toEqual({ command: "/nowhere/.kimi-code/bin/kimi", args: ["acp"], env: undefined })
  })
  it("runs Kimi Code before a kimi found earlier on PATH, and never the old Python Kimi CLI", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "kimi-home-"))
    const bin = path.join(home, "bin")
    mkdirSync(bin)
    // `uv tool install kimi-cli`: a Python console script, its login without --region
    writeFileSync(path.join(bin, "kimi"), "#!/Users/you/.local/share/uv/tools/kimi-cli/bin/python3\nimport sys\n", { mode: 0o755 })
    expect(oldKimiCli(path.join(bin, "kimi"))).toBe(true)
    expect(kimiBinary(home, bin)).toBeUndefined()
    expect(await spawnFor(kimi, { home, PATH: bin, fetchArchive: async () => "/cache/kimi", install: async () => "fetched-kimi-code" })).toMatchObject({ command: "fetched-kimi-code" })
    mkdirSync(path.join(home, ".kimi-code/bin"), { recursive: true })
    writeFileSync(path.join(home, ".kimi-code/bin/kimi"), "\xcf\xfa\xed\xfe binary", { mode: 0o755 })
    expect(oldKimiCli(path.join(home, ".kimi-code/bin/kimi"))).toBe(false)
    expect(await spawnFor(kimi, { home, PATH: bin, fetchArchive: async () => "/cache/kimi", install: async () => "fetched-kimi-code" })).toMatchObject({ command: path.join(home, ".kimi-code/bin/kimi"), args: ["acp"] })
  })
})

describe("a turn that fails to authenticate", () => {
  it("is told apart from any other failed turn, by ACP's code or the adapter's words (#111)", () => {
    expect(authFailed({ code: -32000, message: "Authentication required" })).toBe(true)
    expect(authFailed({ message: "Failed to authenticate: OAuth session expired and could not be refreshed" })).toBe(true)
    expect(authFailed({ message: "not logged in: run `kimi login`" })).toBe(true)
    expect(authFailed({ code: -32603, message: "the model is overloaded" })).toBe(false)
    expect(authFailed({ message: "the agent exited (1) before its turn ended" })).toBe(false)
  })
})

// #244: Codex's elevated Windows sandbox waits on a UAC prompt nobody answers in a chat, so every command failed
describe("Codex's Windows sandbox", () => {
  const s = { command: "npx", args: ["-y", "@agentclientprotocol/codex-acp@2.9.0"], env: { A: "1" } }
  const none = () => { throw new Error("no file") }
  it("unelevated on Windows, the agent's own env kept", () => {
    const w = codexOnWindows(s, { platform: "win32", home: "C:/Users/me", env: {}, read: none })
    expect(w.env).toEqual({ A: "1", CODEX_CONFIG: JSON.stringify({ windows: { sandbox: "unelevated" } }) })
  })
  it("left alone elsewhere", () => {
    expect(codexOnWindows(s, { platform: "darwin", env: {}, read: none })).toBe(s)
    expect(codexOnWindows(s, { platform: "linux", env: {}, read: none })).toBe(s)
  })
  it("the person's own choice stands", () => {
    expect(codexOnWindows(s, { platform: "win32", env: { CODEX_CONFIG: "{}" }, read: none })).toBe(s)
    expect(codexOnWindows(s, { platform: "win32", env: {}, read: () => 'model = "x"\n[windows]\nsandbox = "elevated"\n' })).toBe(s)
    expect(codexOnWindows(s, { platform: "win32", env: {}, read: () => 'windows.sandbox = "mxc"\n' })).toBe(s)
  })
  it("a sandbox line under another table isn't theirs for Windows", () => {
    const w = codexOnWindows(s, { platform: "win32", env: {}, read: () => '[windows]\nother = 1\n[profiles.x]\nsandbox = "y"\n' })
    expect(w.env?.CODEX_CONFIG).toContain("unelevated")
  })
})
