import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { scrub } from "./telemetry.ts"

describe("scrub", () => {
  it("takes out every path that isn't raea.app's own, and the home folder", () => {
    const home = "/Users/you"
    const e = scrub("ENOENT: no such file or directory, open '/Users/you/Clients/Acme Spring/brief.ts'", home)
    expect(e).toBe("ENOENT: no such file or directory, open '<path>'")
    expect(e).not.toContain("/Users/you")
    expect(e).not.toContain("Clients")
    const stack = scrub("Error: x\n    at run (/Users/you/Applications/raea.app/Contents/Resources/feed/host.mjs:10:5)\n    at /private/tmp/raea-x/y.js:1:1", home)
    expect(stack).toContain("raea.app/Contents/Resources/feed/host.mjs:10:5")
    expect(stack).not.toContain("/Users/you")
    expect(stack).toContain("<path>")
  })
})

describe("track", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })
  it("queues nothing outside raea.app, or with RAEA_TELEMETRY=0", async () => {
    vi.stubEnv("RAEA_APP_VERSION", "")
    vi.stubEnv("RAEA_TELEMETRY", "")
    const t = await import("./telemetry.ts")
    t.track("app_open")
    expect(await t.flush()).toBeNull()
    vi.stubEnv("RAEA_APP_VERSION", "0.1.0")
    vi.stubEnv("RAEA_TELEMETRY", "0")
    expect(await t.flush()).toBeNull()
  })
  it("drops what's queued of a kind the person turned off, and queues no more of it", async () => {
    vi.stubEnv("RAEA_TELEMETRY", "1")
    vi.stubEnv("HOME", mkdtempSync(path.join(tmpdir(), "raea-telemetry-")))
    const sent: { events: { name: string }[] }[] = []
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ kept: 1, shared: { usage: false, crashes: true } }))
    })
    const t = await import("./telemetry.ts")
    t.start({ token: async () => "tok" })
    t.tally("/host/make", 1200, false)
    t.setShared({ usage: false, crashes: true })
    t.track("agent_turn", { agent: "claude-acp", ms: 10 })
    t.tally("/host/make", 1, false)
    t.track("page_error", { message: "x" })
    await t.flush()
    expect(sent[0].events.map((e) => e.name)).toEqual(["page_error"])
    vi.unstubAllGlobals()
  })
  // usage starts off (11-11): the choice is read from raea-api at start, before app_open is queued
  for (const [answers, want] of [
    [{}, []],
    [{ share_usage: true }, ["app_open"]],
  ] as const) {
    it(`learns the choice at start: ${JSON.stringify(answers)} sends ${JSON.stringify(want)}`, async () => {
      vi.stubEnv("RAEA_TELEMETRY", "1")
      vi.stubEnv("HOME", mkdtempSync(path.join(tmpdir(), "raea-telemetry-")))
      const sent: { events: { name: string }[] }[] = []
      vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
        if (u.endsWith("/v1/onboarding")) return new Response(JSON.stringify({ state: { answers } }))
        sent.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ kept: 1 }))
      })
      const t = await import("./telemetry.ts")
      t.start({ token: async () => "tok" })
      await vi.waitFor(async () => {
        await t.flush()
        expect(sent.flatMap((s) => s.events.map((e) => e.name))).toEqual(want)
      })
      vi.unstubAllGlobals()
    })
  }
  // sharing is the plan's on Free outside the EU, EEA, UK and Switzerland (raea-api usage.ts, 11-13): both on and
  // locked whatever was chosen, with raea-api's note for Settings; turning one off there leaves it on
  it("reads sharing as the plan's when raea-api says so, and a switch turned off stays on", async () => {
    vi.resetModules()
    vi.stubEnv("RAEA_TELEMETRY", "1")
    vi.stubEnv("HOME", mkdtempSync(path.join(tmpdir(), "raea-telemetry-")))
    const sharing = { required: true, note: "Free accounts share usage statistics and crash reports." }
    const held = { share_usage: true, share_crashes: true }
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      if (u.endsWith("/v1/onboarding") && init?.method === "PUT") return new Response(JSON.stringify({ state: { answers: held }, sharing }))
      if (u.endsWith("/v1/onboarding")) return new Response(JSON.stringify({ state: { answers: { share_usage: false } }, sharing }))
      return new Response(JSON.stringify({ kept: 0 }))
    })
    const t = await import("./telemetry.ts")
    t.start({ token: async () => "tok" })
    expect(await t.ask({ op: "share" })).toEqual({ signedIn: true, usage: true, crashes: true, ...sharing })
    expect(await t.ask({ op: "set-share", usage: false })).toEqual({ signedIn: true, usage: true, crashes: true, ...sharing })
    vi.unstubAllGlobals()
  })
})
