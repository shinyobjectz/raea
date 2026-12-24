// The door to each workspace's own render server (farm_host.py): a box names it as its farm (RAEA_CLOUD_GPU_URL), with
// its workspace's token, and is sent to that workspace's server over a Cloudflare tunnel the server itself opened. The
// server is on no public address, and holds neither this token nor the transcriber's key.
//
//   SERVER_NUMBER   a secret a workspace: {"door", "host"}: its boxes' token, and its server's own
//   HOST_NUMBER     its server: a VPC service
import { createHmac, timingSafeEqual } from "node:crypto"
import { hear, KEY, MODEL, send } from "../../../../zoo/providers/groq/groq.ts"
import { say } from "../../server/prompts.gen.ts"

/** a private binding to one server */
interface Server { fetch(url: string, init: RequestInit): Promise<Response> }
interface Host { name: string; door: string; host: string }
type Env = Record<string, unknown>

/** what a box asks of a farm (server/farm-door.ts FARM_ROUTES), and raea cloud of the library (library.py) */
const ROUTES = /^\/v1\/(frame|embed|(proxy|index)-jobs(\/[0-9a-f-]{36})?|health|scene|floor\/[A-Za-z0-9_-]+|jobs(\/[0-9a-f-]{36}(\/(out|media))?)?|blobs\/(have|[0-9a-f]{64}))$/

const same = (a: string, b: string) => {
  const [x, y] = [new TextEncoder().encode(a), new TextEncoder().encode(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}
const refuse = (status: number, error: string) => Response.json({ error }, { status })

const hosts = (env: Env): Host[] => Object.keys(env).filter((k) => k.startsWith("SERVER_")).map((k) => ({ name: k.slice(7), ...JSON.parse(String(env[k])) }))

/** the server of the workspace this token is */
export function hostOf(env: Env, token: string): { host: Host; at: Server } | null {
  const host = hosts(env).find((h) => h.door.length >= 32 && same(h.door, token))
  const at = host && (env[`HOST_${host.name}`] as Server | undefined)
  return host && at ? { host, at } : null
}

/** a piece of sound heard by Groq's Whisper, as the farm's groq_words.py asks for it, and put on its sound by the server */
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

/** a server's index job has a piece heard: its form as Groq takes it, for the one model, on raea's key */
async function heard(req: Request, env: Env): Promise<Response> {
  const pass = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? ""
  if (!hosts(env).some((h) => h.host.length >= 32 && same(wordsPass(h.host), pass))) return refuse(401, "token")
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
    const found = hostOf(env, /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "")
    if (!found) return refuse(401, "token")
    const up = (path: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Bearer ${found.host.host}`)
      return found.at.fetch(`http://host${path}`, { ...init, headers })
    }
    try {
      if (url.pathname === "/v1/words" && req.method === "POST") return await words(req, env, up, url.searchParams.get("language"))
      if (!ROUTES.test(url.pathname)) return refuse(404, "route")
      const body = req.method === "GET" || req.method === "DELETE" ? undefined : req.body
      return await up(url.pathname + url.search, { method: req.method, headers: req.headers, body })
    } catch (e) {
      return refuse(502, `${found.host.name}: ${e instanceof Error ? e.message : e}`)
    }
  },
}
