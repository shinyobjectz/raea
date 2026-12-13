import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { bundledAgent, bundledIds } from "./bundled.ts"
import { spawnFor, type RegistryAgent } from "./registry.ts"

const carried = (agents: Record<string, { package: string; entry: string }>, files: string[] = []) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-bundled-"))
  writeFileSync(path.join(dir, "agents.json"), JSON.stringify({ agents }))
  for (const f of files) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    writeFileSync(path.join(dir, f), "")
  }
  return dir
}
const codex = (version: string): RegistryAgent => ({ id: "codex-acp", name: "Codex", version, distribution: { npx: { package: `@x/codex-acp@${version}`, args: ["--acp"] } } })

describe("the adapters the app carries", () => {
  it("finds one whose script is there, and none when the list, the entry or the file is missing", () => {
    const dir = carried({ "codex-acp": { package: "@x/codex-acp@2.0.0", entry: "codex-acp/node_modules/@x/codex-acp/dist/index.js" }, gone: { package: "gone@1.0.0", entry: "gone/index.js" } }, ["codex-acp/node_modules/@x/codex-acp/dist/index.js"])
    expect(bundledAgent("codex-acp", dir)).toEqual({ package: "@x/codex-acp@2.0.0", entry: path.join(dir, "codex-acp/node_modules/@x/codex-acp/dist/index.js") })
    expect(bundledAgent("gone", dir)).toBeUndefined()
    expect(bundledAgent("claude-acp", dir)).toBeUndefined()
    expect(bundledIds(dir)).toEqual(["codex-acp"])
    expect(bundledAgent("codex-acp", path.join(dir, "nowhere"))).toBeUndefined()
    expect(bundledIds(path.join(dir, "nowhere"))).toEqual([])
  })

  it("never names a script outside its folder", () => {
    const dir = carried({ out: { package: "out@1.0.0", entry: "../agents.json" }, abs: { package: "abs@1.0.0", entry: "/etc/hosts" } })
    expect(bundledAgent("out", dir)).toBeUndefined()
    expect(bundledAgent("abs", dir)).toBeUndefined()
  })
})

describe("an agent's start, with the app's own adapter", () => {
  const own = { package: "@x/codex-acp@2.0.0", entry: "/app/agents/codex-acp/index.js" }
  const none = () => {
    throw new Error("npm must not be asked")
  }

  it("runs the carried adapter on the app's Node with no npm when it is the registry's version", async () => {
    const s = await spawnFor(codex("2.0.0"), { bundled: () => own, npx: none, npxHas: () => false, node: "/app/node" })
    expect(s).toMatchObject({ command: "/app/node", args: ["/app/agents/codex-acp/index.js", "--acp"] })
  })

  it("runs it too when the registry has a newer one that isn't here yet, fetching that one behind it", async () => {
    const asked: string[] = []
    const s = await spawnFor(codex("2.1.0"), { bundled: () => own, npxHas: () => false, node: "/app/node", npx: async (pkg) => void asked.push(pkg) })
    expect(s).toMatchObject({ command: "/app/node", args: ["/app/agents/codex-acp/index.js", "--acp"] })
    expect(asked).toEqual(["@x/codex-acp@2.1.0"])
  })

  it("does not lose the turn when that fetch fails", async () => {
    const s = await spawnFor(codex("2.1.0"), { bundled: () => own, npxHas: () => false, node: "/app/node", npx: async () => Promise.reject(new Error("npm couldn't install (1, EPERM)")) })
    expect(s.command).toBe("/app/node")
  })

  it("runs the registry's newer one once it is on this computer", async () => {
    const s = await spawnFor(codex("2.1.0"), { bundled: () => own, npxHas: () => true, npx: async () => {} })
    expect(s).toMatchObject({ command: "npx", args: ["-y", "@x/codex-acp@2.1.0", "--acp"] })
  })

  it("goes through npx as before when the app carries none", async () => {
    const asked: string[] = []
    const s = await spawnFor(codex("2.1.0"), { bundled: () => undefined, npx: async (pkg) => void asked.push(pkg) })
    expect(s.command).toBe("npx")
    expect(asked).toEqual(["@x/codex-acp@2.1.0"])
  })
})
