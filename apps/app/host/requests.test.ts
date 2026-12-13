import { spawn, type ChildProcess } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import type { IncomingMessage } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { BadRequest, jsonBody, statusOf } from "./requests.ts"

// One malformed POST body used to take the whole feed host down (raea 0.1.4 review, "Crashes and data loss"): the
// body was parsed inside the request's "end" handler, outside any try, so a stray "{" to any /host/* route threw where
// nothing caught it and every chat and render stopped with the host. A body that isn't a JSON object is now the
// asker's mistake (400), a route that throws answers its request, and the host stays up.

const body = (s: string) => jsonBody(Object.assign(Readable.from(s ? [s] : []), {}) as unknown as IncomingMessage)

describe("a request's body", () => {
  it("is its JSON object, or {} when empty", async () => {
    expect(await body('{"op":"read"}')).toEqual({ op: "read" })
    expect(await body("")).toEqual({})
  })
  it("that isn't a JSON object is a 400", async () => {
    for (const bad of ["{", "not json", "null", "[1]", '"op"', "3"]) {
      const e = await body(bad).catch((x: unknown) => x)
      expect([bad, e instanceof BadRequest, statusOf(e, 502)]).toEqual([bad, true, 400])
    }
    expect(statusOf(new Error("the render failed"), 502)).toBe(502)
  })
})

// The host itself, as raea.app runs it (host/node.ts), in a folder of its own: nothing of this computer's is read or kept.
describe("the feed's host", () => {
  let dir = ""
  let host: ChildProcess
  let base = ""
  let exited: number | null | undefined
  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "raea-host-body-"))
    mkdirSync(path.join(dir, "home"), { recursive: true })
    const port = await new Promise<number>((ok) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port
        s.close(() => ok(p))
      })
    })
    base = `http://127.0.0.1:${port}`
    host = spawn(process.execPath, ["host/node.ts", "--port", String(port)], {
      cwd: path.join(import.meta.dirname, ".."),
      env: {
        ...process.env,
        HOME: path.join(dir, "home"),
        GIT_CONFIG_GLOBAL: path.join(dir, "gitconfig"),
        RAEA_NO_OPEN: "1",
        RAEA_NO_POSTMORTEM: "1",
        RAEA_AUDIO_MUTE: "1",
        RAEA_TELEMETRY: "0",
        RAEA_UPDATE: "0",
        RAEA_LIBRARY_AUTO: "0",
        RAEA_FEED_KEEP: "0",
        RAEA_KEYCHAIN: "raea-test-signed-out",
        RAEA_KEYS_KEYCHAIN: "raea-test-no-keys",
        RAEA_ACCOUNT: path.join(dir, "account.json"),
        RAEA_SESSIONS_DIR: path.join(dir, "sessions"),
        RAEA_APP_PREFS: path.join(dir, "app-prefs.json"),
        RAEA_FEED_MEDIA: path.join(dir, "media"),
        RAEA_NODE_FILE: path.join(dir, "node.json"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    host.once("exit", (code) => (exited = code))
    let out = ""
    await new Promise<void>((ok, no) => {
      host.stdout!.on("data", (d) => ((out += d), /raea node on/.test(out) && ok()))
      host.stderr!.on("data", (d) => (out += d))
      host.once("exit", (code) => no(new Error(`the host exited (${code}) as it started: ${out.slice(-800)}`)))
    })
  }, 60_000)
  afterAll(() => {
    host?.kill()
    rmSync(dir, { recursive: true, force: true })
  })

  const post = (route: string, raw: string) => fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: raw })

  it("answers a malformed body 400 on any route, the agents' among them, and goes on answering", { timeout: 30_000 }, async () => {
    // /host/acp, /host/desk and /host/sessions answer through reply(); /host/repo awaits the body itself
    for (const route of ["/host/acp", "/host/desk", "/host/repo", "/host/sessions"]) {
      for (const bad of ["{", "null"]) {
        const r = await post(route, bad)
        expect([route, bad, r.status]).toEqual([route, bad, 400])
      }
    }
    expect(exited).toBeUndefined()
    // and the host is still there for the next request
    const r = await post("/host/sessions", JSON.stringify({ op: "read", conn: "c-still-here" }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ updates: [], before: 0, more: false })
  })
})
