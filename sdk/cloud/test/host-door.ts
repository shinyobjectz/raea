// deploy/host/door.ts: each workspace's token reaches its own server and no other, and nothing past a farm's routes
import { KEY, MODEL } from "../../../zoo/providers/groq/groq.ts"
import assert from "node:assert/strict"
import door, { homesOf, homesPass, homesSig, rollPass, sshPass, tokenOf, wordsPass, workspaceToken } from "../deploy/host/door.ts"

const seen: { to: string; path: string; auth: string | null; body: string }[] = []
const server = (to: string) => ({ async fetch(u: string, i: RequestInit) {
  const r = new Request(u, { ...i, ...(i.body ? { duplex: "half" } : {}) } as RequestInit)
  seen.push({ to, path: new URL(u).pathname + new URL(u).search, auth: r.headers.get("authorization"), body: await r.text() })
  return u.endsWith("/v1/widen") ? Response.json({ words: [{ text: "wide" }] }) : Response.json({ to })
} })
const K = "k".repeat(40), H = tokenOf(K, "host", "1"), H2 = tokenOf(K, "host", "2")
const a = tokenOf(K, "door", "1"), b = tokenOf(K, "door", "2")
const env = { SERVERS_KEY: K, HOST_1: server("one"), HOST_2: server("two"), [KEY]: "k" }
const ask = (path: string, token: string, init: RequestInit = {}) => (door.fetch as (r: Request, e: unknown) => Promise<Response>)(new Request(`https://door${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } }), env)

assert.deepEqual(await (await ask("/v1/health", a)).json(), { to: "one" })
assert.deepEqual(await (await ask("/v1/jobs?args=%5B%22render%22%5D", b, { method: "POST", body: "tar" })).json(), { to: "two" })
assert.deepEqual(seen.map((s) => [s.to, s.auth, s.path, s.body]), [["one", `Bearer ${H}`, "/v1/health", ""], ["two", `Bearer ${H2}`, "/v1/jobs?args=%5B%22render%22%5D", "tar"]])
for (const t of ["", "x", H, wordsPass(H), a.slice(1), tokenOf(K, "door", "3"), tokenOf("", "door", "1")]) assert.equal((await ask("/v1/health", t)).status, 401, t)
assert.equal((await ask("/v1/waits", a, { method: "POST", body: "{}" })).status, 200)
seen.pop()
for (const p of ["/v1/shell", "/v1/widen", "/v1/files", "/v1/jobs/../shell", "/"]) assert.equal((await ask(p, a)).status, 404, p)
assert.equal(seen.length, 2)

const real = globalThis.fetch
let tries = 0
globalThis.fetch = (async (_u: string, i: RequestInit) => {
  const f = i.body as FormData
  assert.equal(f.get("model"), MODEL)
  assert.ok(String(f.get("prompt")).length > 10)
  return ++tries < 2 ? new Response("", { status: 429 }) : Response.json({ duration: 1, text: "hi", words: [{ word: " hi ", start: 0, end: 0.2 }, { word: " " }] })
}) as typeof fetch
const w = await ask("/v1/words?language=en", a, { method: "POST", body: "mp3" })
assert.deepEqual(await w.json(), { model: "groq/whisper-large-v3", duration: 1, text: "hi", words: [{ text: "wide" }] })
assert.deepEqual(JSON.parse(seen.at(-1)!.body), { words: [{ text: "hi", start: 0, end: 0.2 }], mp3: "bXAz" })
// a server's own index job: heard on raea's key by the pass made for it, for the one model, and by no other token
const piece = (model: string) => { const f = new FormData(); f.set("model", model); f.set("prompt", "a prompt long enough"); f.set("file", new Blob(["x"]), "p.mp3"); return f }
assert.equal((await ask("/v1/transcribe", wordsPass(H), { method: "POST", body: piece(MODEL) })).status, 200)
assert.equal((await ask("/v1/transcribe", wordsPass(H), { method: "POST", body: piece("other") })).status, 400)
for (const t of [a, H, "", wordsPass("another")]) assert.equal((await ask("/v1/transcribe", t, { method: "POST", body: piece(MODEL) })).status, 401)
globalThis.fetch = real
// a project's machine at its address, through its workspace's token alone
assert.deepEqual(await (await ask("/agents/t-1/v1/shell?x=1", a, { method: "POST", body: "{}" })).json(), { to: "one" })
assert.equal(seen.at(-1)!.path, "/agents/t-1/v1/shell?x=1")
for (const p of ["/agents/", "/agents/T/x", "/agents/../v1/widen"]) assert.equal((await ask(p, a)).status, 404, p)

// raea cloud's token for a workspace says whose homes to open; one made for another server, or by a caller's header, doesn't
const heads: (string | null)[] = []
const whose = async (token: string, h: Record<string, string> = {}) => {
  Object.assign(env, { HOST_1: { fetch: async (u: string, i: RequestInit) => (heads.push(new Headers(i.headers).get("x-raea-homes")), Response.json({})) } })
  const r = await ask("/agents/t-1/healthz", token, { headers: h })
  Object.assign(env, { HOST_1: server("one") })
  return [r.status, heads.pop()]
}
const W = homesOf(K, "acme"), S1 = homesSig(K, "1", W)
assert.deepEqual(await whose(workspaceToken(K, "1", "acme"), { "x-raea-homes": "theirs" }), [200, `${W}.${S1}`])
assert.deepEqual(await whose(a, { "x-raea-homes": "theirs" }), [200, null])
for (const t of [`${a}.${W}`, `${a}.${W}.${homesSig(K, "2", W)}`, `${a}.${homesOf(K, "other")}.${S1}`, `.${W}.${S1}`]) assert.equal((await whose(t))[0], 401, t)
assert.ok(!W.includes("acme") && W !== homesOf(K, "other"))

// homes: a workspace's under its own key, by a server that was asked for them, with its own pass and no other
const store = new Map<string, { body: string; sha256: string }>(), going = new Map<string, { at: string; sha256: string; parts: string[] }>()
const up2 = (id: string) => ({ uploadId: id, uploadPart: async (n: number, d: ArrayBuffer) => ((going.get(id)!.parts[n - 1] = Buffer.from(d).toString()), { partNumber: n, etag: "e" }), complete: async () => (store.set(going.get(id)!.at, { body: going.get(id)!.parts.join(""), sha256: going.get(id)!.sha256 }), { size: 1 }) })
Object.assign(env, { HOMES: {
  get: async (k: string) => (store.has(k) ? { body: store.get(k)!.body, customMetadata: { sha256: store.get(k)!.sha256 } } : null),
  head: async (k: string) => (store.has(k) ? { customMetadata: { sha256: store.get(k)!.sha256 } } : null),
  delete: async (k: string) => void store.delete(k),
  createMultipartUpload: async (at: string, o: { customMetadata: { sha256: string } }) => (going.set("u", { at, sha256: o.customMetadata.sha256, parts: [] }), up2("u")),
  resumeMultipartUpload: (_: string, id: string) => up2(id),
} })
const sha = "a".repeat(64), mine = homesPass(H)
const home = (query: string, method = "GET", body?: string, pass = mine, given = `${W}.${S1}`, of = W) => ask(`/v1/homes/${of}/t-1${query}`, pass, { method, body, headers: { "x-raea-homes": given } })
assert.equal((await home(`?start=${sha}`, "POST")).status, 200)
for (const [n, d] of [[1, "ab"], [2, "c"]]) await home(`?upload=u&part=${n}`, "PUT", String(d))
assert.equal((await home("")).status, 404, "not there before all of it is")
await home("?upload=u", "POST", '{"parts":[]}')
const back = await home("")
assert.deepEqual([await back.text(), back.headers.get("x-raea-sha256"), [...store.keys()]], ["abc", sha, [`${W}/t-1.tar.zst`]])
// asked which it is without bringing it
assert.deepEqual([(await home("", "HEAD")).headers.get("x-raea-sha256"), (await ask(`/v1/homes/${W}/t-2`, mine, { method: "HEAD", headers: { "x-raea-homes": `${W}.${S1}` } })).status], [sha, 404])
// another of the workspace's servers brings the same home back; one never asked for it, or another workspace's, is refused
assert.equal(await (await home("", "GET", undefined, homesPass(H2), `${W}.${homesSig(K, "2", W)}`)).text(), "abc")
assert.equal((await home("", "GET", undefined, homesPass(H2))).status, 401)
for (const g of ["", W, `${homesOf(K, "other")}.${S1}`]) assert.equal((await home("", "GET", undefined, mine, g)).status, 401)
assert.equal((await home("", "GET", undefined, mine, undefined, homesOf(K, "other"))).status, 401)
for (const t of [a, H, wordsPass(H), ""]) assert.equal((await home("", "GET", undefined, t)).status, 401)

// main's builds put on every server by one pass, which opens that alone; and no workspace's token does
const r = rollPass(K)
assert.deepEqual(((await (await ask("/v1/servers", r)).json()) as { servers: { server: string; answers: boolean }[] }).servers.map((s) => [s.server, s.answers]), [["1", true], ["2", true]])
assert.deepEqual(await (await ask(`/v1/servers/2/v1/blobs/${sha}?size=3&at=0`, r, { method: "PUT", body: "abc" })).json(), { to: "two" })
assert.deepEqual([seen.at(-1)!.path, seen.at(-1)!.auth, seen.at(-1)!.body], [`/v1/blobs/${sha}?size=3&at=0`, `Bearer ${H2}`, "abc"])
assert.deepEqual(await (await ask(`/v1/servers/1/v1/builds/0.2.0-main.0123456789?oid=${sha}`, r, { method: "POST" })).json(), { to: "one" })
for (const t of [a, H, mine, wordsPass(H), ""]) assert.equal((await ask("/v1/servers", t)).status, 401)
assert.equal((await ask("/v1/servers/3/v1/builds/x", r)).status, 404)
for (const p of ["/v1/servers/1/v1/jobs", "/v1/servers/1/agents/t-1/v1/shell", "/v1/health"]) assert.equal((await ask(p, r)).status, 401, p)

// its ssh: only the key's own pass for that server opens it, and the server is asked with the one it takes
const up = { headers: { upgrade: "websocket" } }
assert.equal((await ask("/v1/ssh/1", sshPass(K, "1"), up)).status, 404, "a server with no ssh_way.py")
for (const t of [a, H, r, mine, sshPass(K, "2"), ""]) assert.equal((await ask("/v1/ssh/1", t, up)).status, 401)

console.log("host-door: ok")
