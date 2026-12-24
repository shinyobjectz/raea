// The farm as a run on this box reaches it: through this server, which holds the farm's token and never hands it on.
//
// Every box carried the one farm's token in the environment of each agent, shell and `raea` it started (B068: any run
// in any workspace held the key to the farm every workspace renders on). Now what the server starts is given this
// box's own address and a pass in their place:
//
//   RAEA_CLOUD_GPU_URL    http://127.0.0.1:PORT/host/farm
//   RAEA_CLOUD_GPU_TOKEN  a pass made as the server starts, good at that address and nowhere else
//
// so every reader of the two (offload.ts, words.ts, sdk/check's scene and floor) calls as before, and the door sends
// the call on to the farm with the farm's token:
//
//   ANY /host/farm/v1/...   authorization: Bearer PASS, from this machine only   ->   the farm's own answer
//
// Only what a run asks of a farm goes through (FARM_ROUTES): a GPU worker that is a whole raea cloud server has a shell
// and a files route behind the same token, and the pass opens neither.
//
// The farm is the one of this box's own build (farmOf): deploy/roll.sh deploys one a main build, so a box left on its
// build while the fleet moves keeps rendering on a farm that runs its raea.
//
// A workspace with a render server of its own has this box told so (PUT /v1/farm, raea-platform's harness/boxes.ts):
// every call then goes there and none to the farm the box was made with, until it is told otherwise. What it was told
// is kept in memory alone, so a box that starts again is on its own farm until the platform, which looks before it
// gives the box work, tells it again.
import { randomBytes, timingSafeEqual } from "node:crypto"
import { request as http, type IncomingMessage, type ServerResponse } from "node:http"
import { request as https } from "node:https"

export const DOOR = "/host/farm"

/** what a run asks of the farm (deploy/modal/farm.py's routes): its health, a job and its files, the media cache, and
 *  what it hears, sees and measures */
const FARM_ROUTES = /^\/v1\/(health|words|scene|floor\/[A-Za-z0-9_-]+|jobs(\/[0-9a-f-]{36}(\/(out|media))?)?|blobs\/(have|[0-9a-f]{64}))$/

/** The farm of a box's build: the Modal app raea-farm-BUILD (its commit's first 10), as deploy/roll.sh names it, at
 *  the address RAEA_CLOUD_GPU_URL gives for any of the workspace's farms (raea-farm's, or one build's) with that app's
 *  name in it. Any other worker (a GPU server of its own, a test's), or a box whose build isn't known, as named. */
export function farmOf(url: string | undefined, commit?: unknown): string | undefined {
  const build = typeof commit === "string" && /^[0-9a-f]{10,40}$/.test(commit) ? commit.slice(0, 10) : ""
  return url && build ? url.replace(/--raea-farm(-[0-9a-f]{10})?-/, `--raea-farm-${build}-`) : url
}

/** what PUT /v1/farm says, or why it can't be */
export function readTold(v: unknown): Told | string {
  const t = v as { url?: unknown; token?: unknown; at?: unknown } | null
  if (!t || typeof t.at !== "number" || !(t.at > 0)) return "at: when this was decided, in milliseconds"
  if (t.url === null) return { url: null, at: t.at }
  if (typeof t.url !== "string" || !/^https:\/\/[^\s/@]+$/.test(t.url)) return "url: the server's https address, or null for the box's own farm"
  if (typeof t.token !== "string" || !/^[\x21-\x7e]{32,}$/.test(t.token)) return "token: the server's, 32 characters or more"
  return { url: t.url, token: t.token, at: t.at }
}

/** whether the door sends this call on */
export const farmRoute = (path: string): boolean => FARM_ROUTES.test(path)

const loopback = (a: string | undefined) => a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1"

/** the server a box is told to use: its address and token, or none (the box's own farm), and when that was decided */
export interface Told { url: string | null; token?: string; at: number }

export interface Door {
  /** the farm's own address, for this server's health and log */
  readonly farm: string | undefined
  /** when the workspace's own server was decided on, while the box is on one */
  readonly told: number | null
  /** on to another farm; false for a decision older than the one it has, true once it's on it */
  tell(t: Told): boolean
  /** what a child of this server names the farm by: this door and its pass, or nothing when the box names no farm */
  readonly env: Record<string, string>
  /** a request under /host/farm answered: sent on to the farm, or refused */
  handle(req: IncomingMessage, res: ServerResponse, url: URL): void
}

/** this box's door to the farm at `farm` (its address and token, the server's own environment, and the box's build:
 *  farmOf), on this server's port */
export function farmDoor(farm: { url?: string; token?: string; build?: unknown }, port: number, pass = randomBytes(24).toString("hex")): Door {
  const own = { url: farmOf(farm.url, farm.build), token: farm.token }
  let now = own
  let told: Told = { url: null, at: 0 }
  // the farm each job was started on, so one under way ends where it began when the box is told of another
  const began = new Map<string, typeof own>()
  const build = typeof farm.build === "string" ? farm.build : undefined
  const refuse = (res: ServerResponse, status: number, error: string) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error }))
  return {
    get farm() {
      return now.url
    },
    get told() {
      return told.url ? told.at : null
    },
    tell(t) {
      if (t.at < told.at) return false
      told = t
      now = t.url ? { url: t.url, token: t.token } : own
      return true
    },
    get env(): Record<string, string> {
      return now.url ? { RAEA_CLOUD_GPU_URL: `http://127.0.0.1:${port}${DOOR}`, RAEA_CLOUD_GPU_TOKEN: pass } : {}
    },
    handle(req, res, url) {
      const given = Buffer.from(/^Bearer (.+)$/.exec(String(req.headers.authorization ?? ""))?.[1] ?? "")
      const want = Buffer.from(pass)
      if (!loopback(req.socket.remoteAddress) || given.length !== want.length || !timingSafeEqual(given, want)) return void refuse(res, 401, "the farm is reached from this box's own runs only")
      const on = began.get(/^\/v1\/jobs\/([0-9a-f-]{36})/.exec(url.pathname.slice(DOOR.length))?.[1] ?? "") ?? now
      const base = on.url?.replace(/\/+$/, "")
      if (!base) return void refuse(res, 503, "this box names no farm (RAEA_CLOUD_GPU_URL)")
      const path = url.pathname.slice(DOOR.length)
      if (!farmRoute(path)) return void refuse(res, 404, `${req.method} ${path} isn't something a run asks of the farm`)
      const to = new URL(base + path + url.search)
      const headers: Record<string, string | string[] | undefined> = { ...req.headers, host: to.host, authorization: `Bearer ${on.token ?? ""}`, ...(build ? { "x-raea-build": build } : {}) }
      delete headers.connection
      const up = (to.protocol === "https:" ? https : http)(to, { method: req.method, headers }, (back) => {
        res.writeHead(back.statusCode ?? 502, back.headers)
        back.pipe(res)
        if (req.method !== "POST" || path !== "/v1/jobs") return
        let said = ""
        back.on("data", (c: Buffer) => said.length < 4096 && (said += c))
        back.on("end", () => {
          const id = /"id"\s*:\s*"([0-9a-f-]{36})"/.exec(said)?.[1]
          if (id) began.set(id, on)
          if (began.size > 500) began.delete(began.keys().next().value!)
        })
      })
      up.on("error", (e) => (res.headersSent ? res.destroy() : refuse(res, 502, `the farm at ${to.host} didn't answer: ${e.message}`)))
      // the caller went away: the farm's call stops with it
      res.on("close", () => up.destroy())
      req.pipe(up)
    },
  }
}
