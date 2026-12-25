// The door to each workspace's own server (farm_host.py): raea cloud asks here with a workspace's token, and is sent to
// that workspace's server over a Cloudflare tunnel the server itself opened. The server is on no public address, and holds
// neither this token nor the transcriber's key.
//
//   SERVERS_KEY   the one secret: every server's two tokens are made from it and its number (tokenOf), so another server
//                 brings no secret of its own; a server holds its own token, which gives away neither the key nor another's
//   HOMES         R2: each workspace's projects at rest (agents.py), under its own key (homesOf), whichever of its servers
//                 they were on. A server opens the homes of a workspace only with what raea cloud's token brought it
//   SSH_NUMBER    a server's ssh_way.py: a VPC service too
//   HOST_NUMBER   a server: a VPC service. Taken out, its tokens open nothing; a number is never used again
import { createHmac, timingSafeEqual } from "node:crypto"
import { hear, KEY, MODEL, send } from "../../../../zoo/providers/groq/groq.ts"
import { say } from "../../server/prompts.gen.ts"

/** a private binding to one server */
interface Server { fetch(url: string, init: RequestInit): Promise<Response> }
interface Host { name: string; door: string; host: string }  // its workspace's token, and its own
type Env = Record<string, unknown>

/** what raea cloud asks of a server: renders (server/farm-door.ts FARM_ROUTES) and the library (library.py) */
const ROUTES = /^\/v1\/(frame|embed|waits|(proxy|index)-jobs(\/[0-9a-f-]{36})?|health|scene|floor\/[A-Za-z0-9_-]+|jobs(\/[0-9a-f-]{36}(\/(out|media))?)?|blobs\/(have|[0-9a-f]{64}))$/

/** a project's machine on its workspace's server (agents.py): whatever sdk/cloud's server answers there, sockets too */
const AGENT = /^\/agents\/[a-z0-9][a-z0-9_-]{2,63}(\/|$)/
const HOME = /^\/v1\/homes\/([0-9a-f]{32})\/([a-z0-9][a-z0-9_-]{2,63})$/
/** set here for a server, never taken from a caller: whose homes this request may open (KEY.SIGNATURE) */
const HOMES = "x-raea-homes"

const same = (a: string, b: string) => {
  const [x, y] = [new TextEncoder().encode(a), new TextEncoder().encode(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}
const refuse = (status: number, error: string) => Response.json({ error }, { status })

/** a token of server `n`: `door`, its workspace's; `host`, its own (connect.sh makes the same) */
export const tokenOf = (key: string, what: "door" | "host", n: string) => createHmac("sha256", key).update(`${what}:${n}`).digest("hex")
/** a workspace's homes in R2: a name that says nothing of whose they are */
export const homesOf = (key: string, workspace: string) => createHmac("sha256", key).update(`workspace:${workspace}`).digest("hex").slice(0, 32)
/** what lets server `n` open them, and no other server */
export const homesSig = (key: string, n: string, homes: string) => createHmac("sha256", key).update(`homes:${n}:${homes}`).digest("hex")
/** what raea cloud asks with for a workspace on server `n`: DOOR.HOMES.SIGNATURE */
export const workspaceToken = (key: string, n: string, workspace: string) => ((h) => `${tokenOf(key, "door", n)}.${h}.${homesSig(key, n, h)}`)(homesOf(key, workspace))
const hosts = (env: Env): Host[] => {
  const key = String(env.SERVERS_KEY ?? "")
  if (key.length < 32) return []
  return Object.keys(env).filter((k) => /^HOST_\d+$/.test(k)).map((k) => k.slice(5)).map((name) => ({ name, door: tokenOf(key, "door", name), host: tokenOf(key, "host", name) }))
}

/** the server of the workspace this token is, and whose homes it opens there */
export function hostOf(env: Env, token: string): { host: Host; at: Server; homes?: string } | null {
  const [door, homes, sig] = token.split(".")
  const host = hosts(env).find((h) => same(h.door, door))
  const at = host && (env[`HOST_${host.name}`] as Server | undefined)
  if (!host || !at || (homes !== undefined && !same(homesSig(String(env.SERVERS_KEY), host.name, homes), sig ?? ""))) return null
  return { host, at, ...(homes ? { homes: `${homes}.${sig}` } : {}) }
}

/** the server itself, asking with its words pass for a machine of its own (farm_host.py /v1/words) */
function askedBy(env: Env, pass: string): { host: Host; at: Server } | null {
  const host = hosts(env).find((h) => same(wordsPass(h.host), pass))
  return host ? { host, at: env[`HOST_${host.name}`] as Server } : null
}

/** the pass CI puts main builds on every server with (deploy/roll.sh), and nothing else */
export const rollPass = (key: string) => createHmac("sha256", key).update("roll").digest("hex")

/** every server and what it runs (GET /v1/servers), and a build brought to one of them, in parts, then put in place */
const ROLL = /^\/v1\/servers(?:\/(\d+)(\/v1\/(?:blobs\/(?:have|[0-9a-f]{64})|builds\/[A-Za-z0-9.-]+)))?$/
async function roll(req: Request, env: Env, url: URL, [, n, path]: RegExpExecArray): Promise<Response> {
  const pass = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
  if (!hosts(env).length || !same(rollPass(String(env.SERVERS_KEY)), pass)) return refuse(401, "token")
  const to = (h: Host, p: string, init: RequestInit) => (env[`HOST_${h.name}`] as Server).fetch(`http://host${p}`, { ...init, headers: { "content-type": req.headers.get("content-type") ?? "application/octet-stream", authorization: `Bearer ${h.host}` } })
  if (!n) {
    return Response.json({ servers: await Promise.all(hosts(env).map(async (h) => {
      const r = await to(h, "/v1/health", { signal: AbortSignal.timeout(20_000) }).then(async (r) => (r.ok ? ((await r.json()) as Record<string, unknown>) : null)).catch(() => null)
      return { server: h.name, answers: !!r, raea: r?.raea ?? null, commit: r?.commit ?? null, code: r?.server ?? null, models: r?.models ?? null, failed: r?.update_failed ?? null, due: (r?.waits as { due?: boolean } | undefined)?.due ?? null }
    })) })
  }
  const h = hosts(env).find((x) => x.name === n)
  return h ? to(h, path + url.search, { method: req.method, body: req.body }).catch((e) => refuse(502, `${n}: ${e instanceof Error ? e.message : e}`)) : refuse(404, "server")
}

/** a piece of sound heard by Groq's Whisper, as its answer is asked for, and put on its sound by the server */
async function words(req: Request, env: Env, up: (path: string, init: RequestInit) => Promise<Response>, language: string | null): Promise<Response> {
  const key = env[KEY]
  if (typeof key !== "string") return refuse(503, KEY)
  const mp3 = await req.arrayBuffer()
  if (!mp3.byteLength || mp3.byteLength > 24 << 20) return refuse(mp3.byteLength ? 413 : 400, "mp3")
  const r = await hear(key, mp3, say("words.verbatim"), language)
  if (!r.ok) return refuse(502, `groq ${r.status}`)
  const got = (await r.json()) as { duration?: number; text?: string; words?: { word?: string; start?: number; end?: number }[] }
  const heard = (got.words ?? []).filter((w) => w.word?.trim()).map((w) => ({ text: w.word!.trim(), start: w.start ?? 0, end: w.end ?? w.start ?? 0 }))
  const wide = await up("/v1/widen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ words: heard, mp3: Buffer.from(mp3).toString("base64") }) })
  if (!wide.ok) return wide
  return Response.json({ model: `groq/${MODEL}`, duration: got.duration, text: got.text ?? "", words: ((await wide.json()) as { words: unknown }).words })
}

/** the pass a server's own index jobs have what's said heard with, and nothing else (host.sh pass) */
export const wordsPass = (host: string) => createHmac("sha256", host).update("words").digest("hex")

/** the pass a server keeps its projects' homes with, beside the workspace's signature (homesSig) */
export const homesPass = (host: string) => createHmac("sha256", host).update("homes").digest("hex")

/** the pass a Mac with the key reaches server `n`'s sshd with (ssh.mjs), and the one its ssh_way.py takes */
export const sshPass = (key: string, n: string) => createHmac("sha256", key).update(`ssh:${n}`).digest("hex")
const SSH = /^\/v1\/ssh\/(\d+)$/
async function ssh(req: Request, env: Env, n: string): Promise<Response> {
  const pass = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
  const at = env[`SSH_${n}`] as Server | undefined
  if (!hosts(env).length || !same(sshPass(String(env.SERVERS_KEY), n), pass)) return refuse(401, "token")
  if (!at || req.headers.get("upgrade")?.toLowerCase() !== "websocket") return refuse(at ? 426 : 404, "server")
  const own = createHmac("sha256", tokenOf(String(env.SERVERS_KEY), "host", n)).update("ssh").digest("hex")
  return at.fetch("http://host/", { headers: { upgrade: "websocket", authorization: `Bearer ${own}` } }).catch((e) => refuse(502, `${n}: ${e instanceof Error ? e.message : e}`))
}

/** a home kept in parts (a Worker takes no body over 100 MB) and put in place of the last only when all are there */
async function homes(req: Request, env: Env, url: URL, of: string, id: string): Promise<Response> {
  const pass = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
  const host = hosts(env).find((h) => same(homesPass(h.host), pass))
  if (!host || !same(`${of}.${homesSig(String(env.SERVERS_KEY), host.name, of)}`, req.headers.get(HOMES) ?? "")) return refuse(401, "token")
  const r2 = env.HOMES as R2Bucket
  const at = `${of}/${id}.tar.zst`
  const upload = url.searchParams.get("upload")
  if (req.method === "HEAD") {
    const o = await r2.head(at)
    return o ? new Response(null, { headers: { "x-raea-sha256": o.customMetadata?.sha256 ?? "" } }) : refuse(404, "home")
  }
  if (req.method === "GET") {
    const o = await r2.get(at)
    return o ? new Response(o.body, { headers: { "x-raea-sha256": o.customMetadata?.sha256 ?? "" } }) : refuse(404, "home")
  }
  if (req.method === "DELETE") return await r2.delete(at), Response.json({ deleted: true })
  const sha256 = url.searchParams.get("start")
  if (req.method === "POST" && sha256 && /^[0-9a-f]{64}$/.test(sha256)) return Response.json({ upload: (await r2.createMultipartUpload(at, { customMetadata: { sha256 } })).uploadId })
  if (req.method === "PUT" && upload) return Response.json(await r2.resumeMultipartUpload(at, upload).uploadPart(Number(url.searchParams.get("part")), await req.arrayBuffer()))
  if (req.method === "POST" && upload) return Response.json({ bytes: (await r2.resumeMultipartUpload(at, upload).complete(((await req.json()) as { parts: R2UploadedPart[] }).parts)).size })
  return refuse(400, "home")
}

/** a server's index job has a piece heard: its form as Groq takes it, for the one model, on raea's key */
async function heard(req: Request, env: Env): Promise<Response> {
  const pass = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
  if (!hosts(env).some((h) => same(wordsPass(h.host), pass))) return refuse(401, "token")
  const key = env[KEY]
  if (typeof key !== "string") return refuse(503, KEY)
  if (Number(req.headers.get("content-length") ?? 0) > 25 << 20) return refuse(413, "mp3")
  const f = await req.formData()
  if (f.get("model") !== MODEL) return refuse(400, "model")
  return send(key, f)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === "/v1/transcribe" && req.method === "POST") return heard(req, env)
    const rolling = ROLL.exec(url.pathname)
    if (rolling) return roll(req, env, url, rolling)
    const ssh_ = SSH.exec(url.pathname)
    if (ssh_) return ssh(req, env, ssh_[1])
    const home = HOME.exec(url.pathname)
    if (home) return homes(req, env, url, home[1], home[2])
    const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
    const words_ = url.pathname === "/v1/words" && req.method === "POST"
    const found: ReturnType<typeof hostOf> = hostOf(env, token) ?? (words_ ? askedBy(env, token) : null)
    if (!found) return refuse(401, "token")
    const up = (path: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Bearer ${found.host.host}`)
      headers.delete(HOMES)
      if (found.homes) headers.set(HOMES, found.homes)
      return found.at.fetch(`http://host${path}`, { ...init, headers })
    }
    try {
      if (words_) return await words(req, env, up, url.searchParams.get("language"))
      if (!ROUTES.test(url.pathname) && !AGENT.test(url.pathname)) return refuse(404, "route")
      const body = req.method === "GET" || req.method === "DELETE" ? undefined : req.body
      return await up(url.pathname + url.search, { method: req.method, headers: req.headers, body })
    } catch (e) {
      return refuse(502, `${found.host.name}: ${e instanceof Error ? e.message : e}`)
    }
  },
}
