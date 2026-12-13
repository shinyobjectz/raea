import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { keys } from "./keys.ts"
import { PLUGINS } from "../src/plugins/catalog.ts"
import { KEYED, keychain, plugins, type Account } from "./plugins.ts"

// Plugins' keyed accounts: several per plugin, one in use, written where raea's tools read it (~/.raea/env, or Your
// AI's Keychain for made.app and OpenRouter), never returned to the page.

const FAL = "fal_0123456789abcdefWXYZ"
const FAL2 = "fal_9876543210fedcbaQRST"

function setup(env = "") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "plugins-"))
  const envFile = path.join(dir, "env")
  if (env) writeFileSync(envFile, env)
  const secrets = new Map<string, string>()
  const ai = new Map<string, string>()
  let t = 1000
  const p = plugins({ secrets: keychain(secrets), keys: keys(ai), file: path.join(dir, "plugins.json"), envFile, now: () => t++ })
  const ask = <T = { accounts: Account[] }>(b: Record<string, unknown>) => p.ask(b) as Promise<T>
  return { p, ask, envFile, secrets, ai, read: () => readFileSync(envFile, "utf8") }
}

describe("plugins", () => {
  // every real fal key is "<key id>:<secret>"; the colon was refused, so no fal key could be added (11-14)
  it("takes a fal key with its colon", async () => {
    const s = setup()
    const key = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0:9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d"
    const { accounts } = await s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: key } })
    expect(accounts.filter((a) => a.plugin === "fal" && a.active)).toHaveLength(1)
    expect(s.read()).toContain(`FAL_KEY=${key}`)
  })

  it("puts the first account in use and keeps the second waiting", async () => {
    const s = setup("# mine\nRAEA_GEN_VIA=made\n")
    const one = await s.ask({ op: "add", plugin: "fal", label: "Work", fields: { FAL_KEY: FAL } })
    expect(one.accounts).toMatchObject([{ plugin: "fal", label: "Work", active: true, tail: "WXYZ", source: "raea" }])
    expect(s.read()).toBe(`# mine\nRAEA_GEN_VIA=made\nFAL_KEY=${FAL}\n`)
    expect(statSync(s.envFile).mode & 0o777).toBe(0o600)
    const two = await s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: FAL2 } })
    expect(two.accounts.map((a) => [a.label, a.active])).toEqual([["Work", true], ["Account 2", false]])
    expect(s.read()).toContain(`FAL_KEY=${FAL}`)
    // nothing secret goes back to the page
    expect(JSON.stringify(await s.ask({ op: "list" }))).not.toContain(FAL)
  })

  it("switches the account in use, and promotes the newest other one when it's removed", async () => {
    const s = setup()
    await s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: FAL } })
    const { accounts } = await s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: FAL2 } })
    const second = accounts.find((a) => !a.active)!
    await s.ask({ op: "use", id: second.id })
    expect(s.read()).toContain(`FAL_KEY=${FAL2}`)
    const after = await s.ask({ op: "remove", id: second.id })
    expect(after.accounts).toHaveLength(1)
    expect(after.accounts[0].active).toBe(true)
    expect(s.read()).toContain(`FAL_KEY=${FAL}`)
    expect([...s.secrets.keys()].some((k) => k.startsWith(second.id))).toBe(false)
    await s.ask({ op: "remove", id: after.accounts[0].id })
    expect(s.read()).not.toContain("FAL_KEY")
  })

  it("shows a key already in ~/.raea/env and keeps it when another is added", async () => {
    const s = setup(`FAL_KEY=${FAL}\n`)
    const before = await s.ask({ op: "list" })
    expect(before.accounts).toMatchObject([{ id: "env:fal", source: "env", active: true, tail: "WXYZ" }])
    const after = await s.ask({ op: "add", plugin: "fal", label: "Client", fields: { FAL_KEY: FAL2 } })
    expect(after.accounts.map((a) => [a.label, a.active, a.source])).toEqual([["From ~/.raea/env", true, "raea"], ["Client", false, "raea"]])
    expect(s.read()).toBe(`FAL_KEY=${FAL}\n`)
  })

  it("keeps made.app's key in Your AI's Keychain, not in ~/.raea/env", async () => {
    const s = setup()
    await s.ask({ op: "add", plugin: "made", fields: { MADE_API_KEY: "made_sk_0123456789abcdef" } })
    expect(s.ai.get("made")).toBe("made_sk_0123456789abcdef")
    const found = setup()
    found.ai.set("made", "made_sk_aaaaaaaaaaaaaaaa1234")
    expect((await found.ask({ op: "list" })).accounts).toMatchObject([{ id: "keychain:made", active: true, tail: "1234" }])
    await found.ask({ op: "remove", id: "keychain:made" })
    expect(found.ai.has("made")).toBe(false)
  })

  it("writes every field of a two-part key, and leaves out an optional one left empty", async () => {
    const s = setup()
    await s.ask({ op: "add", plugin: "modal", fields: { MODAL_KEY: "ak-0000000000000000", MODAL_SECRET: "as-0000000000000000" } })
    expect(s.read()).toContain("MODAL_KEY=ak-0000000000000000\nMODAL_SECRET=as-0000000000000000")
    await s.ask({ op: "add", plugin: "comfy", fields: { RAEA_COMFY_URL: "https://me--comfy.modal.run" } })
    expect(s.read()).toContain("RAEA_COMFY_URL=https://me--comfy.modal.run")
    expect(s.read()).not.toContain("RAEA_COMFY_TOKEN")
  })

  it("refuses a key that isn't one, and a plugin it doesn't key", async () => {
    const s = setup()
    await expect(s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: "short" } })).rejects.toThrow(/doesn't look right/)
    await expect(s.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: `${FAL}\nEVIL=1` } })).rejects.toThrow(/doesn't look right/)
    await expect(s.ask({ op: "add", plugin: "comfy", fields: { RAEA_COMFY_URL: "not a url" } })).rejects.toThrow(/whole address/)
    await expect(s.ask({ op: "add", plugin: "nope", fields: {} })).rejects.toThrow(/doesn't keep keys/)
  })

  it("renames an account and names a connection", async () => {
    const s = setup()
    const { accounts } = await s.ask({ op: "add", plugin: "fish", fields: { FISH_API_KEY: "00000000000000000000" } })
    const renamed = await s.ask({ op: "rename", id: accounts[0].id, label: "Studio" })
    expect(renamed.accounts[0].label).toBe("Studio")
    expect(await s.ask({ op: "label", connection: "c_123", label: "Work Drive" })).toEqual({ labels: { c_123: "Work Drive" } })
    expect(await s.ask({ op: "label", connection: "c_123", label: "" })).toEqual({ labels: {} })
    await expect(s.ask({ op: "label", connection: "../x", label: "a" })).rejects.toThrow(/id is needed/)
  })

  it("keys exactly what the Plugins page offers a key form for", () => {
    const offered = PLUGINS.flatMap((p) => (p.how.kind === "key" ? [p.how.plugin] : []))
    expect(offered.sort()).toEqual(KEYED.map((k) => k.id).sort())
  })
})
