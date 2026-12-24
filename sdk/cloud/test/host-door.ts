// deploy/host/door.ts: each workspace's token reaches its own server and no other, and nothing past a farm's routes
import { KEY, MODEL } from "../../../zoo/providers/groq/groq.ts"
import assert from "node:assert/strict"
import door, { wordsPass } from "../deploy/host/door.ts"

const seen: { to: string; path: string; auth: string | null; body: string }[] = []
const server = (to: string) => ({ async fetch(u: string, i: RequestInit) {
  const r = new Request(u, { ...i, ...(i.body ? { duplex: "half" } : {}) } as RequestInit)
  seen.push({ to, path: new URL(u).pathname + new URL(u).search, auth: r.headers.get("authorization"), body: await r.text() })
  return u.endsWith("/v1/widen") ? Response.json({ words: [{ text: "wide" }] }) : Response.json({ to })
} })
const H = "h".repeat(40)
const a = "a".repeat(40), b = "b".repeat(40)
const env = { SERVER_ONE: JSON.stringify({ door: a, host: H }), SERVER_TWO: JSON.stringify({ door: b, host: "h2" }), SERVER_BAD: JSON.stringify({ door: "", host: "h" }), SERVER_GONE: JSON.stringify({ door: "c".repeat(40), host: "h" }), HOST_BAD: server("bad"), HOST_ONE: server("one"), HOST_TWO: server("two"), [KEY]: "k" }
const ask = (path: string, token: string, init: RequestInit = {}) => (door.fetch as (r: Request, e: unknown) => Promise<Response>)(new Request(`https://door${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } }), env)

assert.deepEqual(await (await ask("/v1/health", a)).json(), { to: "one" })
assert.deepEqual(await (await ask("/v1/jobs?args=%5B%22render%22%5D", b, { method: "POST", body: "tar" })).json(), { to: "two" })
assert.deepEqual(seen.map((s) => [s.to, s.auth, s.path, s.body]), [["one", `Bearer ${H}`, "/v1/health", ""], ["two", "Bearer h2", "/v1/jobs?args=%5B%22render%22%5D", "tar"]])
for (const t of ["", "x", H, wordsPass(H), "a".repeat(39), "c".repeat(40)]) assert.equal((await ask("/v1/health", t)).status, 401, t)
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
for (const t of [a, H, "", wordsPass("h2")]) assert.equal((await ask("/v1/transcribe", t, { method: "POST", body: piece(MODEL) })).status, 401)
globalThis.fetch = real
console.log("host-door: ok")
