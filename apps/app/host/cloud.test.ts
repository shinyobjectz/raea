import { createServer, type Server } from "node:http"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { cloud, STUDIO } from "./cloud"

// raea.app's cloud sign-in (cloud.ts): a link out with a one-time state, the session posted back as a form from raea
// cloud's own origin, kept per workspace, renewed and signed out. The keychain is a Map here.
const kept = new Map<string, string>()
const keys = { get: async (n: string) => kept.get(n) ?? null, set: async (n: string, v: string) => void kept.set(n, v), delete: async (n: string) => void kept.delete(n) }
let server: Server
let port = 0
let t = 1_000_000
const c = cloud({ port: () => port, keys, file: path.join(mkdtempSync(path.join(tmpdir(), "raea-cloud-")), "cloud.json"), now: () => t })
const SESSION = "A".repeat(40) + "_-b9"

beforeAll(async () => {
  server = createServer((req, res) => void c.receive(req, res))
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  port = (server.address() as { port: number }).port
})
afterAll(() => server.close())

const post = (form: Record<string, string>, origin = new URL(STUDIO).origin) =>
  fetch(`http://127.0.0.1:${port}/host/cloud-signin`, { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) })
const stateOf = async () => new URL((await c.ask({ op: "start" }) as { url: string }).url.replace("#/link", "link")).searchParams.get("state")!

test("start hands out raea cloud's link page with this host's port and a one-time state", async () => {
  const { url } = (await c.ask({ op: "start" })) as { url: string }
  expect(url.startsWith(`${STUDIO}#/link?port=${port}&state=`)).toBe(true)
  expect((await c.ask({ op: "status" })) as object).toMatchObject({ waiting: true })
})

test("a session posted from raea cloud with a live state is kept; the state is spent", async () => {
  const state = await stateOf()
  const r = await post({ state, session: SESSION, workspace: "northwind", email: "ann@example.com" })
  expect(r.status).toBe(200)
  expect(await r.text()).toContain("raea.app is signed in")
  expect(kept.get("session:northwind")).toBe(SESSION)
  expect(((await c.ask({ op: "status" })) as { workspaces: { id: string }[] }).workspaces.map((w) => w.id)).toEqual(["northwind"])
  expect(await c.ask({ op: "sessions" })).toMatchObject({ sessions: { northwind: SESSION } })
  // the same state again: spent
  expect((await post({ state, session: SESSION, workspace: "evil" })).status).toBe(400)
  expect(kept.has("session:evil")).toBe(false)
})

test("refused: another origin, an unknown or expired state, a session that isn't one", async () => {
  expect((await post({ state: await stateOf(), session: SESSION, workspace: "x1" }, "https://evil.example")).status).toBe(403)
  expect((await post({ state: "made-up-state-made-up-state", session: SESSION, workspace: "x2" })).status).toBe(400)
  const old = await stateOf()
  t += 11 * 60_000
  expect((await post({ state: old, session: SESSION, workspace: "x3" })).status).toBe(400)
  expect((await post({ state: await stateOf(), session: "has spaces in it, not sealed", workspace: "x4" })).status).toBe(400)
  expect([...kept.keys()].filter((k) => /x\d/.test(k))).toEqual([])
})

test("renew replaces a signed-in workspace's session; signout forgets it", async () => {
  await c.ask({ op: "renew", workspace: "northwind", session: SESSION + "new" })
  expect(kept.get("session:northwind")).toBe(SESSION + "new")
  await expect(c.ask({ op: "renew", workspace: "nobody", session: SESSION })).rejects.toThrow(/isn't signed in/)
  await c.ask({ op: "signout", workspace: "northwind" })
  expect(kept.has("session:northwind")).toBe(false)
  expect(await c.ask({ op: "sessions" })).toMatchObject({ sessions: {} })
})

test("media: a cloud file downloaded once into the cache, by its address without the query; other hosts refused", async () => {
  const { cloudMedia } = await import("./cloud-media")
  const dir = mkdtempSync(path.join(tmpdir(), "raea-cloud-media-"))
  let gets = 0
  const m = cloudMedia({ dir, fetcher: (async () => { gets++; return new Response("frames") }) as typeof fetch })
  const a = await m("https://pub-x.r2.dev/castle/cb-a-9x16.mp4?X-Amz-Signature=one")
  const b = await m("https://pub-x.r2.dev/castle/cb-a-9x16.mp4?X-Amz-Signature=two#t=1.2")
  expect(a).toBe(b)
  expect(a.startsWith(dir) && a.endsWith(".mp4")).toBe(true)
  expect(gets).toBe(1)
  const { readFileSync } = await import("node:fs")
  expect(readFileSync(a, "utf8")).toBe("frames")
  await expect(m("https://evil.example/x.mp4")).rejects.toThrow(/not evil.example/)
  await expect(m("http://pub-x.r2.dev/x.mp4")).rejects.toThrow()
})
