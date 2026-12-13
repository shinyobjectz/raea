import { mkdtempSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

// Report a bug (bugs.ts): what's kept for a report, what "See what's sent" shows, and what's sent to raea-api, against
// a stand-in raea-api on this machine.
let api: Server
let got: { auth?: string; body: any }[] = []
let answer = { status: 200, body: { id: "bug_0123456789abcdef" } as Record<string, unknown> }

beforeAll(async () => {
  api = createServer((req, res) => {
    let b = ""
    req.on("data", (d) => (b += d)).on("end", () => {
      got.push({ auth: req.headers.authorization, body: JSON.parse(b) })
      res.statusCode = answer.status
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify(answer.body))
    })
  })
  await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok))
  vi.stubEnv("RAEA_API", `http://127.0.0.1:${(api.address() as { port: number }).port}`)
  vi.stubEnv("RAEA_APP_VERSION", "1109.5")
})
afterAll(() => (api.close(), vi.unstubAllEnvs()))

async function make(token: string | null = "dev-token") {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-bugs-"))
  const log = path.join(dir, "app.log")
  writeFileSync(log, [...Array.from({ length: 400 }, (_, i) => `line ${i}`), `render failed: open '${homedir()}/Clients/Acme Spring/brief.ts'`].join("\n") + "\n")
  const { bugs, noteCall, noteError } = await import("./bugs.ts")
  const b = bugs({ token: async () => token, diag: async () => ({ version: "1109.5", log: { path: `${homedir()}/Library/Logs/raea/app.log` }, account: { login: "dana", device: "d1" } }), log: () => log })
  return { b, noteCall, noteError }
}

describe("bug reports", () => {
  it("keeps the session's trail and shows it, private paths taken out", async () => {
    const { b, noteCall, noteError } = await make()
    noteCall("/host/make", 1234.4, 500)
    noteCall("/host/feed/events", 5, 200) // a stream: not kept
    await b.ask({ op: "note", kind: "screen", to: "feed" })
    await b.ask({ op: "note", kind: "screen", to: "feed" }) // the same screen again: once
    await b.ask({ op: "note", kind: "screen", to: "settings" })
    await b.ask({ op: "note", kind: "error", message: `can't read '${homedir()}/Clients/Acme/x.mov'`, where: "feed" })
    noteError(new Error("host broke"))
    const p = (await b.ask({ op: "preview" })) as any
    expect(p.app.version).toBe("1109.5")
    expect(p.trail.map((c: any) => `${c.route} ${c.ms} ${c.status}`)).toEqual(["/host/make 1234 500"])
    expect(p.screens.map((s: any) => s.to)).toEqual(["feed", "settings"])
    expect(p.errors.map((e: any) => e.where)).toEqual(["page feed", "host"])
    expect(p.log).toHaveLength(300)
    expect(p.log.at(-1)).toBe("render failed: open '<path>'")
    const all = JSON.stringify(p)
    expect(all).not.toContain("Acme")
    expect(all).not.toContain(homedir())
  })

  it("sends the words with the trail, or the words alone when diagnostics are off", async () => {
    const { b } = await make()
    got = []
    expect(await b.ask({ op: "send", text: "  The render button does nothing  ", diagnostics: true, page: "feed" })).toEqual({ id: "bug_0123456789abcdef" })
    expect(await b.ask({ op: "send", text: "Plans page is blank", diagnostics: false })).toEqual({ id: "bug_0123456789abcdef" })
    expect(got[0].auth).toBe("Bearer dev-token")
    expect(got[0].body).toMatchObject({ text: "The render button does nothing", source: "desktop", page: "feed", app: { version: "1109.5" } })
    expect(got[0].body.diagnostics.trail).toBeInstanceOf(Array)
    expect(got[1].body.diagnostics).toBeUndefined()
  })

  it("says what to do when it can't send", async () => {
    await expect((await make()).b.ask({ op: "send", text: "  " })).rejects.toThrow("Say what went wrong")
    await expect((await make(null)).b.ask({ op: "send", text: "x" })).rejects.toThrow("Sign in")
    answer = { status: 429, body: { error: "too_many", message: "That's a lot of reports today." } }
    await expect((await make()).b.ask({ op: "send", text: "x" })).rejects.toThrow("That's a lot of reports today.")
  })
})
