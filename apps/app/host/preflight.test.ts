import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { preflight, preflightEvent, probes, type Probes } from "./preflight.ts"

const fine: Probes = { home: async () => {}, temp: async () => {}, network: async () => {}, port: async () => {}, agent: async () => {} }

describe("what a first turn needs from this computer", () => {
  it("passes every check on a computer that allows them", async () => {
    const checks = await preflight(fine)
    expect(checks.map((c) => [c.id, c.ok])).toEqual([["home", true], ["temp", true], ["network", true], ["port", true], ["agent", true]])
    expect(preflightEvent(checks)).toEqual({ ok: true, failed: [] })
  })

  it("says which check failed, why in the computer's words, and what to do", async () => {
    const eperm = Object.assign(new Error("EPERM: operation not permitted, mkdir 'C:\\Users\\x\\.raea'"), { code: "EPERM" })
    const cert = Object.assign(new TypeError("fetch failed"), { cause: { code: "SELF_SIGNED_CERT_IN_CHAIN", message: "self-signed certificate in certificate chain" } })
    const checks = await preflight({ ...fine, home: async () => Promise.reject(eperm), network: async () => Promise.reject(cert) })
    const by = Object.fromEntries(checks.map((c) => [c.id, c]))
    expect(by.home).toMatchObject({ ok: false, class: "permission" })
    expect(by.home.fix).toMatch(/home folder/)
    expect(by.network).toMatchObject({ ok: false, class: "certificate" })
    expect(by.network.fix).toMatch(/proxy|certificate/)
    expect(by.temp.ok && by.port.ok).toBe(true)
    // only the checks' names and classes leave the computer
    expect(preflightEvent(checks)).toEqual({ ok: false, failed: ["home", "network"], home: "permission", network: "certificate" })
    expect(JSON.stringify(preflightEvent(checks))).not.toContain("Users")
  })

  it("counts an app without its bundled agents, without calling the computer unfit", async () => {
    const checks = await preflight({ ...fine, agent: async () => Promise.reject(new Error("no bundled agents")) })
    expect(preflightEvent(checks)).toEqual({ ok: true, failed: ["agent"], agent: "not_bundled" })
  })

  it("really writes a home folder, opens a port and looks for the bundle", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "raea-preflight-"))
    const p = probes({ home, fetch: (async () => new Response(null, { status: 200 })) as typeof fetch, bundled: () => ["claude-acp"] })
    expect((await preflight(p)).every((c) => c.ok)).toBe(true)
    const blocked = probes({ home: "/dev/null/nope", fetch: (async () => new Response(null, { status: 503 })) as typeof fetch, bundled: () => [] })
    expect((await preflight(blocked)).filter((c) => !c.ok).map((c) => c.id)).toEqual(["home", "network", "agent"])
  })
})
