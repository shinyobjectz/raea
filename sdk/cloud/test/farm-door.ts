// The box's door to the farm (server/farm-door.ts): node test/farm-door.ts
// A farm stood in by a server here, the door on another: what a run is given names the door and never the farm's token,
// the door sends a farm call on with the farm's token and its body whole, and opens nothing else.
import assert from "node:assert/strict"
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { readFileSync } from "node:fs"
import { DOOR, farmDoor, farmOf, farmRoute } from "../server/farm-door.ts"

const FARM_TOKEN = "the-farms-own-token-0123456789"
const seen: { method: string; url: string; auth: string; body: Buffer }[] = []
const read = async (req: IncomingMessage) => {
  const parts: Buffer[] = []
  for await (const c of req) parts.push(c as Buffer)
  return Buffer.concat(parts)
}
const farm = createServer(async (req, res) => {
  const body = await read(req)
  seen.push({ method: req.method ?? "", url: req.url ?? "", auth: String(req.headers.authorization), body })
  if (req.headers.authorization !== `Bearer ${FARM_TOKEN}`) return res.writeHead(401).end("{}")
  if (req.url === "/v1/health") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ raea: "1.2.3" }))
  if (req.url?.startsWith("/v1/jobs?")) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "j", got: body.length }))
  res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "no such job" }))
})
await new Promise<void>((ok) => farm.listen(0, "127.0.0.1", ok))
const farmUrl = `http://127.0.0.1:${(farm.address() as AddressInfo).port}/`

let door = farmDoor({ url: farmUrl, token: FARM_TOKEN }, 0)
const box = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://box")
  if (url.pathname.startsWith(`${DOOR}/`)) return door.handle(req, res, url)
  res.writeHead(404).end()
})
await new Promise<void>((ok) => box.listen(0, "127.0.0.1", ok))
const port = (box.address() as AddressInfo).port
door = farmDoor({ url: farmUrl, token: FARM_TOKEN }, port)

try {
  // what a run is given: this box's door and a pass, never the farm's address or token
  assert.equal(door.env.RAEA_CLOUD_GPU_URL, `http://127.0.0.1:${port}/host/farm`)
  const pass = door.env.RAEA_CLOUD_GPU_TOKEN
  assert.ok(pass.length >= 32 && pass !== FARM_TOKEN)
  assert.ok(!JSON.stringify(door.env).includes(FARM_TOKEN))
  assert.notEqual(farmDoor({ url: farmUrl, token: FARM_TOKEN }, port).env.RAEA_CLOUD_GPU_TOKEN, pass, "each server start makes its own pass")
  // a box that names no farm gives its runs none
  assert.deepEqual(farmDoor({}, port).env, {})
  const at = (p: string) => `${door.env.RAEA_CLOUD_GPU_URL}${p}`
  const auth = { authorization: `Bearer ${pass}` }

  // a farm call goes on with the farm's token, and its answer comes back as the farm gave it
  const h = await fetch(at("/v1/health"), { headers: auth })
  assert.equal(h.status, 200)
  assert.deepEqual(await h.json(), { raea: "1.2.3" })
  assert.equal(seen.at(-1)!.auth, `Bearer ${FARM_TOKEN}`)
  // a job's folder arrives whole, with its query
  const folder = new Uint8Array(3_000_000).map((_, i) => i % 251)
  const j = await fetch(at(`/v1/jobs?args=${encodeURIComponent('["render","a.tsx"]')}&gpus=2`), { method: "POST", headers: { ...auth, "content-type": "application/octet-stream" }, body: folder })
  assert.deepEqual(await j.json(), { id: "j", got: folder.length })
  assert.equal(seen.at(-1)!.url, `/v1/jobs?args=${encodeURIComponent('["render","a.tsx"]')}&gpus=2`)
  assert.ok(seen.at(-1)!.body.equals(Buffer.from(folder)))
  // the farm's own refusal is the answer
  const none = await fetch(at("/v1/jobs/00000000-0000-4000-8000-000000000000"), { headers: auth })
  assert.equal(none.status, 404)
  assert.deepEqual(await none.json(), { error: "no such job" })

  // without the pass, or with the farm's token or none: refused here, and the farm never hears of it
  const n = seen.length
  for (const a of [undefined, "Bearer wrong", `Bearer ${FARM_TOKEN}`, `Bearer ${pass}x`]) assert.equal((await fetch(at("/v1/health"), { headers: a ? { authorization: a } : {} })).status, 401)
  // a worker that is a whole raea cloud server has a shell and files behind its token: the pass opens neither
  for (const p of ["/v1/shell", "/v1/run", "/v1/files?path=x", "/v1/acp", "/v1/login", "/v1/claude-token", "/v1/jobs/../shell", "/healthz", "/v1/blobs/nothex"]) {
    const r = await fetch(at(p), { method: "POST", headers: auth, body: "{}" })
    assert.equal(r.status, 404, p)
  }
  assert.equal(seen.length, n)
  for (const p of ["/v1/health", "/v1/words", "/v1/scene", "/v1/floor/fc-01ABC_x", "/v1/jobs", "/v1/jobs/00000000-0000-4000-8000-000000000000", "/v1/jobs/00000000-0000-4000-8000-000000000000/out", "/v1/jobs/00000000-0000-4000-8000-000000000000/media", "/v1/blobs/have", `/v1/blobs/${"a".repeat(64)}`]) assert.ok(farmRoute(p), p)

  // a farm that doesn't answer is said so, as a 502
  const dead = farmDoor({ url: "http://127.0.0.1:9", token: FARM_TOKEN }, port, pass)
  const live = door
  door = dead
  const d = await fetch(at("/v1/health"), { headers: auth })
  assert.equal(d.status, 502)
  assert.match(((await d.json()) as { error: string }).error, /didn't answer/)
  door = live

  // the farm of the box's own build (deploy/roll.sh deploys one a main build), from the address of any of the workspace's
  // farms; another worker, or a box whose build isn't known, as named
  const sha = "34922c79ab0123456789abcdef0123456789abcd"
  assert.equal(farmOf("https://raea--raea-farm-api.us-east.modal.run", sha), "https://raea--raea-farm-34922c79ab-api.us-east.modal.run")
  assert.equal(farmOf("https://raea--raea-farm-0123456789-api.us-east.modal.run/", sha), "https://raea--raea-farm-34922c79ab-api.us-east.modal.run/")
  assert.equal(farmOf("https://raea--raea-farm-api.us-east.modal.run", undefined), "https://raea--raea-farm-api.us-east.modal.run")
  assert.equal(farmOf("https://raea--raea-farm-api.us-east.modal.run", "unknown"), "https://raea--raea-farm-api.us-east.modal.run")
  assert.equal(farmOf("http://raea-cloud-gpu:8080", sha), "http://raea-cloud-gpu:8080")
  assert.equal(farmOf(undefined, sha), undefined)
  assert.equal(farmDoor({ url: "https://raea--raea-farm-api.us-east.modal.run", token: FARM_TOKEN, build: sha }, port).farm, "https://raea--raea-farm-34922c79ab-api.us-east.modal.run")
  assert.match(readFileSync(new URL("../server/main.ts", import.meta.url), "utf8"), /farmDoor\(\{[^\n]*build: buildOf\(\)\?\.commit \}/)

  // the server gives what it starts the door, and no child of it the farm's token
  const main = readFileSync(new URL("../server/main.ts", import.meta.url), "utf8")
  assert.match(main, /k === "RAEA_CLOUD_GPU_TOKEN"[^\n]*delete env\[k\]/)
  assert.match(main, /return \{ \.\.\.env, \.\.\.door\.env \}/)
  console.log("ok a run reaches its build's farm through its box's door: the farm's token stays with the server, and the door opens only what a run asks of a farm")
} finally {
  farm.close()
  box.close()
  farm.closeAllConnections()
  box.closeAllConnections()
}
