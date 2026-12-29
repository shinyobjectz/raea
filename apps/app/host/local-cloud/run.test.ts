import { existsSync, mkdtempSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import type { RegistryAgent } from "../acp/registry"
import { boxArgs, boxSpawn, registerAgent, startBox } from "./box"
import { FixedLengthStream } from "./fixed-length"
import { bucketOn, diskName, keyName, localCloud, storageOn } from "./run"
import { headerSafe, macAgent, pageWs, workerWs } from "./serve"

// raea cloud's Worker on the Mac (run.ts): Durable Object storage on SQLite, R2 on disk, and the Worker itself when
// it's built (build.mjs needs a raea-platform checkout; without one that test is skipped)
const tmp = () => mkdtempSync(path.join(tmpdir(), "raea-local-cloud-"))

test("storage: sql.exec as Cloudflare's (rows, one, a schema of several statements), the key-value calls, the alarm", async () => {
  let rang = 0
  const s = storageOn(path.join(tmp(), "a.sqlite"), async () => void rang++)
  s.sql.exec("CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, b BLOB); CREATE TABLE u (x)")
  s.sql.exec("INSERT INTO t VALUES (?, ?, ?)", "a", 1, new Uint8Array([1, 2]).buffer)
  s.sql.exec("INSERT INTO t VALUES (?, ?, ?)", "b", undefined, null)
  expect(s.sql.exec("SELECT id, n FROM t ORDER BY id").toArray()).toEqual([{ id: "a", n: 1 }, { id: "b", n: null }])
  expect(s.sql.exec<{ n: number }>("SELECT n FROM t WHERE id = ?", "a").one().n).toBe(1)
  expect(s.sql.exec("SELECT b FROM t WHERE id = 'a'").one().b).toBeInstanceOf(ArrayBuffer)
  expect(() => s.sql.exec("SELECT * FROM t").one()).toThrow(/exactly one/)
  await s.put("origin", "http://x")
  await s.put({ a: 1, b: [2] })
  expect(await s.get("origin")).toBe("http://x")
  expect([...(await s.get(["a", "b", "zz"])).entries()]).toEqual([["a", 1], ["b", [2]]])
  await s.delete("a")
  expect(await s.get("a")).toBeUndefined()
  await s.setAlarm(Date.now() + 20)
  expect(await s.getAlarm()).toBeGreaterThan(0)
  await new Promise((ok) => setTimeout(ok, 80))
  expect(rang).toBe(1)
  expect(await s.getAlarm()).toBeNull()
  s.close()
})

test("R2 on disk: put, head, ranged get, list with a prefix and a delimiter, delete, a multipart upload", async () => {
  const root = tmp()
  const b = bucketOn(path.join(root, "files"))
  await b.put("library/f-1", "hello world", { httpMetadata: { contentType: "text/plain" }, customMetadata: { filename: "a.txt" } })
  await b.put("library/sub/f-2", new Uint8Array([1, 2, 3]))
  await b.put("other/f-3", "x")
  expect((await b.head("library/f-1"))?.customMetadata).toEqual({ filename: "a.txt" })
  expect(await (await b.get("library/f-1", { range: { offset: 6, length: 5 } }))!.text()).toBe("world")
  const h = new Headers()
  ;(await b.get("library/f-1"))!.writeHttpMetadata(h)
  expect(h.get("content-type")).toBe("text/plain")
  expect((await b.list({ prefix: "library/" })).objects.map((o) => o.key)).toEqual(["library/f-1", "library/sub/f-2"])
  const d = await b.list({ prefix: "library/", delimiter: "/" })
  expect([d.objects.map((o) => o.key), d.delimitedPrefixes]).toEqual([["library/f-1"], ["library/sub/"]])
  await b.delete("other/f-3")
  expect(await b.head("other/f-3")).toBeNull()
  const u = await b.createMultipartUpload("big/f-4", { customMetadata: { filename: "big.mp4" } })
  const p2 = await b.resumeMultipartUpload("big/f-4", u.uploadId).uploadPart(2, "def")
  const p1 = await b.resumeMultipartUpload("big/f-4", u.uploadId).uploadPart(1, "abc")
  await b.resumeMultipartUpload("big/f-4", u.uploadId).complete([p2, p1])
  expect(await (await b.get("big/f-4"))!.text()).toBe("abcdef")
  expect((await b.head("big/f-4"))?.customMetadata).toEqual({ filename: "big.mp4" })
  // a key's ".." stays a name inside the bucket's folder, never a way out of it
  await b.put("../escape", "x")
  expect(await (await b.get("../escape"))!.text()).toBe("x")
  expect(existsSync(path.join(root, "escape"))).toBe(false)
})

test("a streamed file reaches R2 through a FixedLengthStream, as the Worker sends it; the wrong length is an error", async () => {
  const b = bucketOn(path.join(tmp(), "files"))
  const through = (text: string, n: number) => {
    const f = new FixedLengthStream(n)
    void new Response(text).body!.pipeTo(f.writable as never).catch(() => {})
    return f.readable
  }
  await b.put("bots/x/f-1", through("hello", 5))
  expect(await (await b.get("bots/x/f-1"))!.text()).toBe("hello")
  const u = await b.createMultipartUpload("bots/x/f-2")
  const p = await b.resumeMultipartUpload("bots/x/f-2", u.uploadId).uploadPart(1, through("part", 4) as never)
  await u.complete([p])
  expect(await (await b.get("bots/x/f-2"))!.text()).toBe("part")
  await expect(b.put("bots/x/f-3", through("hello", 4))).rejects.toThrow(/too many bytes/)
  await expect(b.put("bots/x/f-3", through("hello", 6))).rejects.toThrow(/all expected bytes/)
  expect(await b.head("bots/x/f-3")).toBeNull()
})

test("a local workspace's ids: the page's mac / mac-<id>, the Worker's default / <id>", () => {
  expect([workerWs("mac"), workerWs("mac-studio"), workerWs("northwind"), workerWs(null)]).toEqual(["default", "studio", undefined, undefined])
  expect([pageWs("default"), pageWs("studio")]).toEqual(["mac", "mac-studio"])
})

test("the Mac's local box runs Google's AI as Antigravity, not the registry's Gemini CLI entry that personal accounts can't use", async () => {
  const gemini: RegistryAgent = { id: "gemini", name: "Gemini CLI", version: "0.74.1", distribution: { npx: { package: "@google/gemini-cli@0.74.1", args: ["--acp"] } } }
  const agy: RegistryAgent = { id: "antigravity-acp", name: "Google Antigravity", version: "1.6.2", distribution: { binary: { "darwin-aarch64": { archive: "https://x/agy.tar.gz", cmd: "./antigravity", args: ["acp", "--process-per-session"] } } } }
  const kimi: RegistryAgent = { id: "kimi", name: "Kimi CLI", version: "1.52.0", distribution: { npx: { package: "@moonshot-ai/kimi-code@2.10.0", args: ["acp"] } } }
  const entries = async () => [gemini, agy, kimi]
  const started: string[] = []
  const spawn = async (a: RegistryAgent) => (started.push(a.id), { command: `/${a.id}`, args: a.distribution.binary?.["darwin-aarch64"]?.args ?? [] })
  expect(await macAgent("gemini", { entries, spawn })).toEqual({ name: "Google Antigravity", version: "1.6.2", spawn: { command: "/antigravity-acp", args: ["acp", "--process-per-session"] } })
  // an AI with no successor still starts its own entry, and an id the registry doesn't list is refused
  expect((await macAgent("kimi", { entries, spawn })).name).toBe("Kimi CLI")
  expect(started).toEqual(["antigravity-acp", "kimi"])
  await expect(macAgent("cursor", { entries, spawn })).rejects.toMatchObject({ status: 400 })
})

const built = path.join(import.meta.dirname, "out", "worker.mjs")
test.skipIf(!existsSync(built))("the Worker on the Mac: its workspace, an agent, a board, a project, kept across a restart", async () => {
  const dir = tmp()
  const worker = await import(built)
  const call = async (c: Awaited<ReturnType<typeof localCloud>>, m: string, p: string, b?: unknown) => {
    const r = await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))
    return { status: r.status, json: (await r.json()) as any }
  }
  let c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  expect((await call(c, "GET", "/v1/workspaces")).json.data.map((w: { id: string }) => w.id)).toEqual(["default"])
  const a = (await call(c, "POST", "/v1/agents", { name: "Mac agent" })).json
  expect(a.id).toMatch(/^ag_/)
  expect((await call(c, "POST", "/v1/boards", { name: "Mac board" })).status).toBe(201)
  // a project starts on a workflow (raea cloud, 11-25): the one every workspace has, "Projects"
  const wf = (await call(c, "GET", "/v1/triggers")).json.data.find((t: { kind: string }) => t.kind === "form")
  const p = (await call(c, "POST", "/v1/projects", { workflow: wf.id, title: "First local project", brief: "make a thing" })).json
  expect(p).toMatchObject({ object: "project", title: "First local project" })
  c.close()
  c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  expect((await call(c, "GET", "/v1/projects")).json.data.map((x: { id: string }) => x.id)).toEqual([p.id])
  expect((await call(c, "GET", "/v1/boards")).json.data.map((x: { name: string }) => x.name)).toEqual(["Mac board"])
  c.close()
})

test("R2 on a Windows disk: keys with characters its names can't have come back as they were", async () => {
  const b = bucketOn(path.join(tmp(), "files"), true)
  const keys = ['files/Cut 2: "final"?.mp4', "files/100%.txt", "files/a.", "files/b|c<d>*.png", "files/plain.txt"]
  for (const k of keys) await b.put(k, k)
  expect((await b.list({ prefix: "files/" })).objects.map((o) => o.key).sort()).toEqual([...keys].sort())
  for (const k of keys) {
    expect(await (await b.get(k))!.text()).toBe(k)
    expect(keyName(diskName(k))).toBe(k)
    expect(diskName(k.slice(6))).not.toMatch(/[<>:"|?*]|[. ]$/)
  }
})

test("on Windows the box's agent is started without a shell, and its preload is named by its URL", () => {
  const app = "C:\\raea\\node"
  const o = { platform: "win32" as const, env: { PATH: "" }, node: `${app}\\node.exe`, exists: (f: string) => f === `${app}\\node.exe` || f === `${app}\\node_modules\\npm\\bin\\npx-cli.js` || f === "C:\\x\\cursor-agent.cmd" }
  expect(boxSpawn({ command: "npx", args: ["-y", "p"] }, o)).toEqual({ command: `${app}\\node.exe`, args: [`${app}\\node_modules\\npm\\bin\\npx-cli.js`, "-y", "p"] })
  expect(() => boxSpawn({ command: "C:\\x\\cursor-agent.cmd", args: [] }, o)).toThrow(/pick another AI/)
  expect(boxArgs("/a b/loopback.mjs", "/s.mjs")).toEqual(["--import", "file:///a%20b/loopback.mjs", "/s.mjs"])
})

// the agent server is raea's own (sdk/cloud/server): there when this checkout sits in raea's tree
const boxServer = path.resolve(import.meta.dirname, "../../../../sdk/cloud/server/main.ts")
test.skipIf(!existsSync(built) || !existsSync(boxServer))("a project runs on the Mac's box: its agent's turn in the response's folder, then the plan's checkpoint", async () => {
  const dir = tmp()
  const worker = await import(built)
  const box = await startBox({ work: path.join(dir, "work"), server: boxServer })
  // the stand-in agent registered as the Mac's agents are (box.ts), and picked
  await registerAgent(box.agents, "turn-agent", { command: process.execPath, args: [path.join(import.meta.dirname, "fixtures/turn-agent.mjs")] })
  expect(box.registered()).toEqual(["turn-agent"])
  const c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9", box, agentFor: () => ({ id: "turn-agent", label: "Stand-in" }) })
  try {
    const call = async (m: string, p: string, b?: unknown) =>
      (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))).json()) as any
    const a = await call("POST", "/v1/agents", { name: "Mac agent" })
    const wf = (await call("GET", "/v1/triggers")).data.find((t: { kind: string }) => t.kind === "form")
    const p = await call("POST", "/v1/projects", { workflow: wf.id, title: "Stand-in run", values: { brief: "write a file" } })
    let q = p
    for (let i = 0; i < 200 && q.status === "working"; i++) {
      await new Promise((ok) => setTimeout(ok, 100))
      q = await call("GET", `/v1/projects/${p.id}`)
    }
    expect(q).toMatchObject({ status: "needs_you", waiting: { step: "Approve the plan" } })
    const made = readdirSync(path.join(dir, "work/threads"), { recursive: true }).map(String).filter((f) => f.endsWith("made.txt"))
    expect(made).toHaveLength(1)
  } finally {
    c.close()
    box.stop()
  }
}, 60_000)

test("a Worker's header Node can send: a file name past Latin-1 as filename*", () => {
  expect(headerSafe("content-disposition", 'inline; filename="boards 01–09.png"')).toBe(`inline; filename="boards 01_09.png"; filename*=UTF-8''boards%2001%E2%80%9309.png`)
  expect(headerSafe("content-type", "image/png")).toBe("image/png")
  expect(headerSafe("x-note", "a–b")).toBe("a_b")
})
