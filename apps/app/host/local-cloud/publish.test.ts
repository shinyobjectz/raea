// Publishing as a workflow's delivery, end to end on this computer's raea cloud (the Worker built for Node, run.ts):
// a delivered project stops at "Publish" in Needs you, Publish posts it through this host's door (publish-door.ts) to
// raea-api, and the project is Done, published. raea-api is a stand-in here, on a local port: no network, no real
// account, nothing posted anywhere. Needs the Worker built from a raea-platform checkout that has publishing
// (node host/local-cloud/build.mjs); skipped without one.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, expect, test } from "vitest"
import { cloudApi, HOME } from "./api.ts"
import { registerAgent, startBox } from "./box.ts"
import { localCloud } from "./run.ts"
import { publishDoor } from "../publish-door.ts"

const built = path.join(import.meta.dirname, "out", "worker.mjs")
const has = existsSync(built) && readFileSync(built, "utf8").includes("/v1/publish/accounts")
const servers: Server[] = []
afterAll(() => servers.forEach((s) => s.close()))
const listen = (handler: Parameters<typeof createServer>[1]) =>
  new Promise<string>((ok) => {
    const s = createServer(handler!).listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`))
    servers.push(s)
  })

/** raea-api's publishing routes for one signed-in device (token "device-token"), and its storage's upload address */
async function raeaApi(o: { plan: "free" | "pro" }) {
  const blobs = new Set<string>()
  const posts = new Map<string, any>()
  const seen: string[] = []
  let origin = ""
  origin = await listen((req, res) => {
    const parts: Buffer[] = []
    req.on("data", (c) => parts.push(c)).on("end", () => {
      const u = new URL(req.url!, origin)
      const say = (v: unknown, status = 200) => (res.writeHead(status, { "content-type": "application/json", etag: '"e"' }), res.end(JSON.stringify(v)))
      if (u.pathname.startsWith("/upload/")) return blobs.add(u.pathname.slice(8)), say({})
      seen.push(`${req.method} ${u.pathname}`)
      if (req.headers.authorization !== "Bearer device-token") return say({ error: "unauthorized" }, 401)
      const b = parts.length ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {}
      if (u.pathname === "/v1/connections") return say({ connections: [{ id: "c-tiktok", provider: "tiktok", name: "@studio", broken: null }, { id: "c-drive", provider: "drive", name: "Drive", broken: null }] })
      if (u.pathname === "/v1/publish/networks") return say({ networks: [{ id: "tiktok", title: "TikTok", limits: { caption: 2200, aspects: ["9:16"], fields: [] } }] })
      if (u.pathname === "/v1/storage/uploads") return say(blobs.has(b.sha256) ? { exists: true } : { url: `${origin}/upload/${b.sha256}` })
      if (u.pathname === "/v1/storage/uploads/complete") return say({ sha256: b.sha256 })
      if (u.pathname === "/v1/posts" && req.method === "POST") {
        if (o.plan === "free") return say({ error: "plan_required", message: "publishing to social networks is part of raea Pro: upgrade in Settings -> Plan" }, 402)
        if (!blobs.has(b.media)) return say({ error: "no_media", message: "that video isn't in your storage; keep it first" }, 404)
        const id = `post-${posts.size + 1}`
        posts.set(id, { id, caption: b.caption, at: b.at ?? Date.now(), canceled_at: null, created_at: Date.now(), targets: b.targets.map((t: any, i: number) => ({ id: `${id}-t${i}`, connection: t.connection, network: "tiktok", account: "@studio", status: "queued", remote_url: null, error: null })) })
        return say({ post: posts.get(id) }, 201)
      }
      if (u.pathname === "/v1/posts/stats") return say({ stats: Object.fromEntries([...posts.values()].flatMap((p) => p.targets.map((t: any) => [t.id, { views: 120 }]))) })
      const p = posts.get(u.pathname.split("/")[3] ?? "")
      return p ? say({ post: p }) : say({ error: "not_found" }, 404)
    })
  })
  return { origin, posts, blobs, seen, goOut: () => posts.forEach((p) => p.targets.forEach((t: any) => Object.assign(t, { status: "published", remote_url: "https://tiktok.test/v/1" }))) }
}

/** a local cloud with one delivered project in it (a video filed in a library, moved in finished), publishing through
 *  the host's door to the stand-in */
async function world(plan: "free" | "pro") {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-publish-"))
  const api = await raeaApi({ plan })
  const door = publishDoor({ token: async () => "device-token", api: () => api.origin })
  const host = await listen((req, res) => void (door.handle(req, res) || (res.writeHead(404), res.end())))
  const worker = await import(built)
  const c = await localCloud({ dir, worker, origin: host, publish: door.env(host) })
  const { call, file } = cloudApi(c)
  const video = path.join(dir, "spring-9x16.mp4")
  writeFileSync(video, Buffer.alloc(4096, 5))
  const agent = await call(HOME, "POST", "/v1/agents", { name: "Editor" })
  const library = (await call(HOME, "POST", "/v1/libraries", { name: "Work", source: { kind: "raea" } })).id
  const folder = (await call(HOME, "POST", "/v1/folders", { library, name: "Spring" })).id
  const item = await file(HOME, video, { library, folder, client: null })
  const now = Date.now()
  const { project } = await call(HOME, "POST", "/v1/projects/import", { agent: agent.id, title: "Spring drop", input: "A 15 second spot", created_at: now - 60_000, delivered_at: now - 1000, events: [], origin: "a test", deliveries: [item], sources: [], repo: false, result: "A 15 second spot for the spring drop, cut to the beat." })
  const ask = async (m: string, p: string, b?: unknown) => {
    const r = await c.fetch(new Request(`${host}${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))
    return { status: r.status, body: (await r.json()) as any }
  }
  return { api, ask, id: project.id as string, status: project.status as string, close: () => c.close() }
}

test.skipIf(!has)("a delivered project is published from its Publish stop, through the host's door, and is Done", async () => {
  const w = await world("pro")
  try {
    expect(w.status).toBe("done")
    expect((await w.ask("GET", "/v1/publish/accounts")).body).toMatchObject({ available: true, accounts: [{ id: "c-tiktok", title: "TikTok", name: "@studio" }] })
    // Publish on a delivered project: it waits in Needs you at "Publish", its post drafted from what it delivered
    const stop = (await w.ask("POST", `/v1/projects/${w.id}/publish`, { op: "draft", accounts: ["c-tiktok"] })).body
    expect(stop).toMatchObject({ status: "needs_you", waiting: { step: "Publish" }, publish: { accounts: ["c-tiktok"], caption: "A 15 second spot for the spring drop, cut to the beat.", at: null }, publishing: { state: "draft" } })
    expect(stop.publish.file).toMatch(/\/f\/library\/file-[0-9a-f]{24}/)
    expect(w.api.posts.size).toBe(0)
    // the caption reworded on the stop, then Publish pressed
    const done = await w.ask("POST", `/v1/projects/${w.id}/decide`, { approve: true, publish: { caption: "Spring is here" } })
    expect(done.status).toBe(200)
    expect(done.body).toMatchObject({ status: "done", waiting: null, publish: { post: "post-1", caption: "Spring is here" }, publishing: { state: "publishing", words: "Publishing to TikTok" } })
    expect(w.api.blobs.size).toBe(1)
    expect(w.api.posts.get("post-1")).toMatchObject({ caption: "Spring is here", targets: [{ connection: "c-tiktok" }] })
    expect(done.body.events.at(-1).text).toBe("Publishing to TikTok")
    // the network answers: the project's post reads as published, with how it's doing
    w.api.goOut()
    const read = (await w.ask("GET", `/v1/projects/${w.id}/publish`)).body
    expect(read).toMatchObject({ standing: { state: "published", words: "Published to TikTok" }, stats: { "post-1-t0": { views: 120 } } })
    expect((await w.ask("GET", `/v1/projects/${w.id}`)).body.publishing).toEqual({ state: "published", words: "Published to TikTok" })
  } finally {
    w.close()
  }
}, 30_000)

test.skipIf(!has)("on a plan that doesn't publish, Publish is refused as an upgrade, and the project stays at its stop", async () => {
  const w = await world("free")
  try {
    await w.ask("POST", `/v1/projects/${w.id}/publish`, { op: "draft", accounts: ["c-tiktok"] })
    const r = await w.ask("POST", `/v1/projects/${w.id}/decide`, { approve: true })
    expect(r.status).toBe(402)
    expect(r.body.error).toMatchObject({ code: "plan_required" })
    expect(r.body.error.message).toContain("raea Pro")
    const t = (await w.ask("GET", `/v1/projects/${w.id}`)).body
    expect(t).toMatchObject({ status: "needs_you", waiting: { step: "Publish" } })
    expect(t.publish.error).toContain("raea Pro")
    expect(w.api.posts.size).toBe(0)
  } finally {
    w.close()
  }
}, 30_000)

test.skipIf(!has)("sent back from Publish, nothing is posted and it goes to its agent again with the notes", async () => {
  const w = await world("pro")
  try {
    await w.ask("POST", `/v1/projects/${w.id}/publish`, { op: "draft", accounts: ["c-tiktok"] })
    const r = await w.ask("POST", `/v1/projects/${w.id}/decide`, { approve: false, note: "Cut the last two seconds first" })
    expect(r.status).toBe(200)
    // it left the stop for its agent (this bare world has no computer for an agent to work on, so the start then
    // fails: what matters here is that it isn't waiting or Done, and wasn't posted)
    expect(["queued", "working", "failed"]).toContain(r.body.status)
    expect(r.body.waiting ?? null).toBeNull()
    expect(r.body.events.some((e: any) => e.text === "Edits asked: Cut the last two seconds first")).toBe(true)
    expect(w.api.posts.size).toBe(0)
    expect(w.api.seen.filter((s) => s.startsWith("POST"))).toEqual([])
  } finally {
    w.close()
  }
}, 30_000)

test("the door passes only publishing's routes, and only with this run's key", async () => {
  const api = await raeaApi({ plan: "pro" })
  const door = publishDoor({ token: async () => "device-token", api: () => api.origin })
  const host = await listen((req, res) => void (door.handle(req, res) || (res.writeHead(404), res.end())))
  const { api: at, key } = door.env(host)
  const get = async (p: string, k = key, method = "GET") => (await fetch(`${at}${p}`, { method, headers: { authorization: `Bearer ${k}` } })).status
  expect(await get("/v1/connections")).toBe(200)
  expect(await get("/v1/connections", "rpd_wrong")).toBe(403)
  expect(await get("/v1/account")).toBe(404)
  expect(await get("/v1/connections/c-tiktok", key, "DELETE")).toBe(404)
  expect(api.seen).toEqual(["GET /v1/connections"])
  const out = publishDoor({ token: async () => null, api: () => api.origin })
  const host2 = await listen((req, res) => void (out.handle(req, res) || (res.writeHead(404), res.end())))
  const e2 = out.env(host2)
  const r = await fetch(`${e2.api}/v1/connections`, { headers: { authorization: `Bearer ${e2.key}` } })
  expect(r.status).toBe(401)
  expect(((await r.json()) as any).message).toContain("Sign in to raea")
})

// the whole way, with an agent: a project started on a workflow that publishes, worked by an agent on this computer's
// box (a stand-in that says where its video is), approved at each of the workflow's own stops, then stopped at Publish
// by the workflow's delivery, with the workflow's accounts. And the same workflow publishing without asking.
const boxServer = path.resolve(import.meta.dirname, "../../../../sdk/cloud/server/main.ts")
async function ran(auto: boolean) {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-publish-run-"))
  const api = await raeaApi({ plan: "pro" })
  const door = publishDoor({ token: async () => "device-token", api: () => api.origin })
  const host = await listen((req, res) => void (door.handle(req, res) || (res.writeHead(404), res.end())))
  const worker = await import(built)
  const box = await startBox({ work: path.join(dir, "work"), server: boxServer })
  // (the agent's words are set once its video is in: registered below; agentFor reads the registration when it runs)
  const c = await localCloud({ dir, worker, origin: host, box, agentFor: () => ({ id: "turn-agent", label: "Stand-in" }), publish: door.env(host) })
  const ask = async (m: string, p: string, b?: unknown) => {
    const r = await c.fetch(new Request(`${host}${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))
    return (await r.json()) as any
  }
  try {
    const primary = await ask("GET", "/v1/agents/primary")
    const fd = new FormData()
    fd.append("file", new File([Buffer.alloc(4096, 7)], "spring-9x16.mp4", { type: "video/mp4" }))
    const up = (await (await c.fetch(new Request(`${host}/v1/files`, { method: "POST", body: fd }))).json()) as { id: string }
    expect(up.id).toMatch(/^file-/)
    await registerAgent(box.agents, "turn-agent", { command: process.execPath, args: [path.join(import.meta.dirname, "fixtures/turn-agent.mjs")], env: { FAKE_ACP_SAY: `The spring spot is cut and rendered. Delivered: ${host}/f/${primary.id}/${up.id}` } })
    const wf = await ask("POST", `/v1/agents/${primary.id}/triggers`, { kind: "form", name: "Spots", deliver: [{ via: "publish", to: "", accounts: ["c-tiktok"], ...(auto ? { auto: true } : {}) }] })
    expect(wf.deliver).toEqual([{ via: "publish", to: "", accounts: ["c-tiktok"], ...(auto ? { auto: true } : {}) }])
    const p = await ask("POST", "/v1/projects", { workflow: wf.id, title: "Spring spot", values: { brief: "a 15 second spot" } })
    expect(p.id).toBeTruthy()
    const stops: string[] = []
    let q = p
    for (let i = 0; i < 600; i++) {
      q = await ask("GET", `/v1/projects/${p.id}`)
      if (q.status === "done" || q.status === "failed" || q.status === "stopped") break
      if (q.status === "needs_you") {
        if (q.waiting?.step === "Publish") break
        stops.push(q.waiting?.step)
        expect(stops.length).toBeLessThan(12)
        await ask("POST", `/v1/projects/${p.id}/decide`, { approve: true, note: "" })
      }
      await new Promise((ok) => setTimeout(ok, 100))
    }
    return { api, ask, q, stops, id: p.id as string, file: up.id }
  } finally {
    servers.push({ close: () => (c.close(), box.stop()) } as unknown as Server)
  }
}

test.skipIf(!has || !existsSync(boxServer))("a project run by an agent on a publishing workflow stops at Publish with the workflow's accounts, and Publish posts it", async () => {
  const w = await ran(false)
  expect(w.q).toMatchObject({ status: "needs_you", waiting: { step: "Publish" }, publish: { accounts: ["c-tiktok"], at: null }, publishing: { state: "draft" } })
  expect(w.q.publish.file).toContain(w.file)
  expect(w.q.publish.caption).toContain("spring spot")
  expect(w.api.posts.size).toBe(0)
  const done = await w.ask("POST", `/v1/projects/${w.id}/decide`, { approve: true })
  expect(done).toMatchObject({ status: "done", publish: { post: "post-1" }, publishing: { words: "Publishing to TikTok" } })
  expect(w.api.posts.get("post-1").targets.map((t: any) => t.connection)).toEqual(["c-tiktok"])
  console.log("stops approved before Publish:", w.stops.join(" | "))
}, 120_000)

test.skipIf(!has || !existsSync(boxServer))("a workflow that publishes without asking posts as soon as its project is delivered, with no Publish stop", async () => {
  const w = await ran(true)
  expect(w.q).toMatchObject({ status: "done", publish: { post: "post-1", accounts: ["c-tiktok"] }, publishing: { words: "Publishing to TikTok" } })
  expect(w.stops).not.toContain("Publish")
  expect(w.api.posts.size).toBe(1)
}, 120_000)
