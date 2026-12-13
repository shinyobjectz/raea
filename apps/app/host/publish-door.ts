// The door raea cloud's Worker on this computer publishes through (raea-platform apps/site/cloud src/harness/publish.ts:
// publishing is a workflow's delivery, and the project's "Publish" stop posts). raea-api answers a signed-in device,
// and this host holds the device's token; the Worker built for Node holds none. So the Worker is told this door as its
// way to raea-api (PUBLISH_API), with a key made for this run (PUBLISH_KEY), and each request it sends here goes on to
// raea-api with the device's token: the same paths, the same answers, raea-api's own refusals (402 plan_required on a
// plan that doesn't publish, 404 no_connection). Only publishing's routes pass, and only with the run's key.
//   GET  /v1/connections, /v1/publish/networks
//   *    /v1/posts...                       the post, its move, cancel, retry and stats
//   POST /v1/storage/uploads[/complete]     the video kept to be published (its bytes go straight to storage)
import { randomBytes, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { API } from "./auth.ts"

export const DOOR = "/host/publish-api"
const ALLOWED = [/^GET \/v1\/connections$/, /^GET \/v1\/publish\/networks$/, /^(GET|POST) \/v1\/posts(\?.*)?$/, /^GET \/v1\/posts\/stats\?ids=[\w,%-]+$/, /^(GET|PATCH|DELETE) \/v1\/posts\/[\w-]+$/, /^POST \/v1\/posts\/[\w-]+\/targets\/[\w-]+\/retry$/, /^POST \/v1\/storage\/uploads(\/complete)?$/]

const read = (req: IncomingMessage) =>
  new Promise<Buffer>((ok, no) => {
    const parts: Buffer[] = []
    let n = 0
    req.on("data", (c: Buffer) => ((n += c.length) > 1024 * 1024 ? (no(new Error("too large")), req.destroy()) : parts.push(c)))
    req.on("end", () => ok(Buffer.concat(parts)))
    req.on("error", no)
  })

export function publishDoor(o: { token: () => Promise<string | null>; api?: () => string; fetcher?: typeof fetch }) {
  const key = `rpd_${randomBytes(24).toString("base64url")}`
  const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  return {
    /** what the Worker is given: where the door is on this host, and this run's key */
    env: (origin: string) => ({ api: `${origin}${DOOR}`, key }),
    /** a request to the door answered (true), or not the door's (false) */
    handle(req: IncomingMessage, res: ServerResponse): boolean {
      const url = req.url ?? ""
      if (url !== DOOR && !url.startsWith(`${DOOR}/`)) return false
      const say = (status: number, error: string, message: string) => {
        res.statusCode = status
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify({ error, message }))
      }
      const path = url.slice(DOOR.length) || "/"
      const method = req.method ?? "GET"
      if (!same(req.headers.authorization ?? "", `Bearer ${key}`)) return say(403, "forbidden", "only this computer's raea cloud publishes through here"), true
      if (!ALLOWED.some((re) => re.test(`${method} ${path}`))) return say(404, "not_served", `the publishing door doesn't serve ${method} ${path.split("?")[0]}`), true
      void (async () => {
        const token = (process.env.RAEA_PUBLISH_API && process.env.RAEA_PUBLISH_TOKEN) || (await o.token())
        if (!token) return say(401, "signed_out", "Sign in to raea to publish (Settings, Account)")
        const body = method === "GET" || method === "DELETE" ? undefined : await read(req)
        // (RAEA_PUBLISH_API, with RAEA_PUBLISH_TOKEN as the device it answers: a check's recorded raea-api on this
        // computer, tools/raea-app/publish-check.mjs; never set in a person's app)
        const api = o.api ? o.api() : process.env.RAEA_PUBLISH_API || API()
        const r = await (o.fetcher ?? fetch)(`${api}${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(30_000) }).catch(() => null)
        if (!r) return say(503, "unreachable", `Can't reach ${new URL(api).host}. Check this computer's connection and try again.`)
        res.statusCode = r.status
        res.setHeader("content-type", r.headers.get("content-type") ?? "application/json")
        res.end(Buffer.from(await r.arrayBuffer()))
      })().catch((e: Error) => (res.headersSent ? res.end() : say(500, "door_error", e.message)))
      return true
    },
  }
}
