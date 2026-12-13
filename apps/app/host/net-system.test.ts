import { createServer, type Server } from "node:http"
import { afterAll, beforeAll, expect, test } from "vitest"
import { netTrouble } from "./onboard-account"
import { raeaHosts, systemFetch, withSystemFallback, type Runner } from "./net-system"

// Node's fetch failing the way it did on Shane's Mac (11-17): TLS that got plain HTTP back
const wrongVersion = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("wrong version number"), { code: "ERR_SSL_WRONG_VERSION_NUMBER" }) })

/** a stand-in for osascript: what it was asked, and the reply it gives */
function system(reply: (spec: { url: string; method: string; headers: Record<string, string>; body?: string }) => object) {
  const asked: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
  const run: Runner = async (s) => {
    const spec = JSON.parse(s)
    asked.push(spec)
    return JSON.stringify(reply(spec))
  }
  return { asked, run }
}

const ok = (json: unknown, status = 200) => ({ status: String(status), headers: { "Content-Type": "application/json" }, body: Buffer.from(JSON.stringify(json)).toString("base64") })
const hosts = () => ["raea.io"]

test("a raea host Node can't reach is asked again the system's way, with its method, headers and body", async () => {
  let nodeAsks = 0
  const base = (async () => (nodeAsks++, Promise.reject(wrongVersion()))) as unknown as typeof fetch
  const s = system(() => ok({ user_code: "ABC234" }))
  const logs: string[] = []
  const f = withSystemFallback(base, hosts, s.run, (l) => logs.push(l))
  const r = await f.fetch("https://api.raea.io/auth/link/code", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer t0k" }, body: JSON.stringify({ device_name: "Mac" }) })
  expect(r.status).toBe(200)
  expect(await r.json()).toEqual({ user_code: "ABC234" })
  expect(s.asked[0]).toMatchObject({ url: "https://api.raea.io/auth/link/code", method: "POST", headers: { "content-type": "application/json", authorization: "Bearer t0k" }, body: '{"device_name":"Mac"}' })
  expect(logs.join("")).toMatch(/ERR_SSL_WRONG_VERSION_NUMBER.*macOS's own reached it/)
  // from now on raea's hosts go the system's way first: Node isn't asked again
  expect(f.preferring()).toBeGreaterThan(Date.now())
  await f.fetch("https://api.raea.io/v1/onboarding")
  expect(nodeAsks).toBe(1)
  expect(s.asked).toHaveLength(2)
})

test("only raea's hosts over https, and only a small body: everything else fails as before", async () => {
  const base = (async () => Promise.reject(wrongVersion())) as unknown as typeof fetch
  const s = system(() => ok({}))
  const f = withSystemFallback(base, hosts, s.run, () => {})
  await expect(f.fetch("https://api.github.com/user")).rejects.toThrow("fetch failed")
  await expect(f.fetch("http://api.raea.io/x")).rejects.toThrow("fetch failed")
  await expect(f.fetch("https://notraea.io/x")).rejects.toThrow("fetch failed")
  await expect(f.fetch("https://api.raea.io/upload", { method: "PUT", body: new Uint8Array(4) })).rejects.toThrow("fetch failed")
  expect(s.asked).toHaveLength(0)
})

test("an answer from Node (any status) or a request the caller gave up on is never asked again", async () => {
  const s = system(() => ok({}))
  const answered = withSystemFallback((async () => new Response("no", { status: 503 })) as unknown as typeof fetch, hosts, s.run, () => {})
  expect((await answered.fetch("https://api.raea.io/x")).status).toBe(503)
  const gaveUp = withSystemFallback((async () => Promise.reject(new DOMException("timed out", "TimeoutError"))) as unknown as typeof fetch, hosts, s.run, () => {})
  await expect(gaveUp.fetch("https://api.raea.io/x", { signal: AbortSignal.timeout(1) })).rejects.toThrow("timed out")
  expect(s.asked).toHaveLength(0)
})

test("both ways failing throws Node's error with the system's reason beside it, said in words", async () => {
  const base = (async () => Promise.reject(wrongVersion())) as unknown as typeof fetch
  const s = system(() => ({ error: "The certificate for this server is invalid.", code: -1202 }))
  const f = withSystemFallback(base, hosts, s.run, () => {})
  const e = await f.fetch("https://api.raea.io/auth/link/code", { method: "POST", body: "{}" }).catch((x: unknown) => x)
  expect(netTrouble(e)).toBe("something on this Mac's network answered in raea.io's place, ERR_SSL_WRONG_VERSION_NUMBER; macOS's own connection said: The certificate for this server is invalid.")
  expect(f.preferring()).toBe(0)
})

test("the system's way stopping too sends raea's hosts back to Node's", async () => {
  let nodeUp = false
  const base = (async () => (nodeUp ? new Response("{}") : Promise.reject(wrongVersion()))) as unknown as typeof fetch
  let systemUp = true
  const s = system(() => (systemUp ? ok({}) : { error: "The Internet connection appears to be offline.", code: -1009 }))
  const f = withSystemFallback(base, hosts, s.run, () => {})
  await f.fetch("https://api.raea.io/a")
  expect(f.preferring()).toBeGreaterThan(0)
  systemUp = false
  nodeUp = true
  expect((await f.fetch("https://api.raea.io/b")).status).toBe(200)
  expect(f.preferring()).toBe(0)
})

test("raeaHosts covers raea.io and RAEA_API's host", () => {
  expect(raeaHosts(undefined)).toEqual(["raea.io"])
  expect(raeaHosts("https://api.staging.example")).toEqual(["raea.io", "api.staging.example"])
})

// the real script through osascript, against a server on this Mac
let server: Server
let port = 0
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      if (req.url === "/empty") return (res.statusCode = 204), res.end()
      res.setHeader("content-type", "application/json")
      res.end(JSON.stringify({ method: req.method, auth: req.headers.authorization, body, said: "ünïcode ✓" }))
    })
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  port = (server.address() as { port: number }).port
})
afterAll(() => server.close())

test.runIf(process.platform === "darwin")("osascript carries a POST through macOS's URL loading and back", async () => {
  const r = await systemFetch(`http://127.0.0.1:${port}/x`, { method: "POST", headers: { authorization: "Bearer abc", "content-type": "application/json" }, body: '{"a":1}' })
  expect(r.status).toBe(200)
  expect(await r.json()).toEqual({ method: "POST", auth: "Bearer abc", body: '{"a":1}', said: "ünïcode ✓" })
  expect((await systemFetch(`http://127.0.0.1:${port}/empty`)).status).toBe(204)
  await expect(systemFetch("http://127.0.0.1:9/nothing-listens")).rejects.toThrow(/connect|server/i)
}, 30_000)
