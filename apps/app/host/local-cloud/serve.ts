// The Mac's own raea cloud workspace on raea.app's host (run.ts makes it). The page reaches it
// at /host/local/<the API's path> (v3/desktop.ts sends a local workspace's requests there), and its files' signed links
// at /f/* on this host. A local workspace's id in the pages is "mac" (the Worker's own "default" workspace) or
// "mac-<id>" (its workspace <id>): the header is mapped on the way in, and the workspace list on the way out. Only
// raea.app's own page may ask (an Origin that isn't this host's is refused); the Worker's key is added here.

import { existsSync, readFileSync, statSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { registry, spawnFor } from "../acp/registry.ts"
import { acpBrain } from "../ideate/brain.ts"
import { accountVoice } from "../ideate/account.ts"
import { liveStage, stageRoute } from "../stage/run.ts"
import { moveIfAsked, workHome } from "./home.ts"
import { restoreIfAsked } from "./backup.ts"
import { existingProjectDir } from "../projects.ts"
import { root as v2Root } from "../workspace.ts"
import { hereLinks } from "./api.ts"
import { asked, found, named, serveFile } from "./files.ts"
import { publishDoor } from "../publish-door.ts"
import { registerAgent, startBox, type Box } from "./box.ts"
import { hostTools } from "./host-tools.ts"
import { migrateV2 } from "./migrate.ts"
import { shownRoutes } from "./shown.ts"
import { headerSafe, localCloud, type LocalCloud } from "./run.ts"
import { osWords } from "../../src/lib/machine.ts"

export { headerSafe }

export const LOCAL_PREFIX = "/host/local"
const HOME = "default"

/** the Worker's workspace for a page's id ("mac" -> "default", "mac-x" -> "x"); undefined for a cloud one */
export const workerWs = (id: string | null | undefined) => (id === "mac" ? HOME : id?.startsWith("mac-") ? id.slice(4) : undefined)
/** the page's id for the Worker's workspace */
export const pageWs = (id: string) => (id === HOME ? "mac" : `mac-${id}`)

/** an ACP agent of the Mac's, by its registry id (host/acp/registry.ts: Claude Code's adapter running the person's own
 *  `claude`, Codex, Kimi...): its name and how it's started (installed first when it has to be, as v2 did on picking) */
async function macAgent(id: string): Promise<{ name: string; version?: string; spawn: { command: string; args: string[]; env?: Record<string, string> } }> {
  const a = (await registry()).find((x) => x.id === id)
  if (!a) throw Object.assign(new Error(`${id} isn't in the ACP registry`), { status: 400 })
  return { name: a.name, version: a.version, spawn: await spawnFor(a) }
}
/** the agent this Mac's projects run on when the person hasn't picked one */
export const DEFAULT_AGENT = "claude-acp"
/** an agent's name from its registry id, until it has started and said its own (claude-acp -> Claude) */
export const agentWords = (id: string): string => {
  const w = id.replace(/-acp$/, "").replace(/[-_]+/g, " ").trim()
  return w ? w[0].toUpperCase() + w.slice(1) : "your AI"
}

/** whether v2's workspaces were moved into this local cloud to the end (an interrupted move is taken up again) */
const movedAlready = (dir: string) => {
  const f = path.join(dir, "migrated.json")
  try {
    return existsSync(f) && !!(JSON.parse(readFileSync(f, "utf8")) as { done_at?: string }).done_at
  } catch {
    return false
  }
}

/** a check's recorded answer to one question of the person's AI (RAEA_AI_STANDIN: a URL the question is posted to,
 *  tools/raea-app/publish-check.mjs): only a workflow's revision is asked there, so a check never waits on a real AI */
function standIn(q: string, signal?: AbortSignal): Promise<string> | null {
  const url = process.env.RAEA_AI_STANDIN
  if (!url || !q.startsWith("You change a raea workflow")) return null
  return fetch(url, { method: "POST", body: q, signal }).then((r) => r.text())
}

export function localCloudRoutes(o: { origin: () => string | undefined; ownPage: (req: IncomingMessage) => boolean; publishToken?: () => Promise<string | null>; review?: (file: string, title: string, item?: string) => Promise<unknown>; dir?: string; worker?: string; boxServer?: string; resolveAgent?: typeof macAgent; /** this computer's raea device token (auth.ts): Ideate's voice is its account's (ideate/account.ts) */ token?: () => Promise<string | null> }) {
  // a move of the work folder the person asked for is made here, before anything opens it (home.ts, #233)
  if (!o.dir) moveIfAsked((l) => console.log(`raea local cloud: ${l}`))
  // and a backup restored last time is put in place, what was there kept beside it (backup.ts)
  if (!o.dir) restoreIfAsked((l) => console.log(`raea local cloud: ${l}`))
  const dir = o.dir ?? workHome()
  // raea cloud's Worker built for Node (build.mjs): beside this file in a checkout, beside the bundled host in raea.app
  const workerFile = o.worker ?? process.env.RAEA_LOCAL_WORKER ?? path.join(import.meta.dirname, "out", "worker.mjs")
  // raea cloud's agent server (sdk/cloud/server): the computer the workspace's agents work on (box.ts). raea.app ships it
  // bundled beside its host (agent server.mjs, v3/ship.mjs); a checkout runs raea's sdk
  const boxServer = o.boxServer ?? process.env.RAEA_BOX_SERVER ?? [path.join(import.meta.dirname, "box.mjs"), path.resolve(import.meta.dirname, "../../../../sdk/cloud/server/main.ts")].find((f) => existsSync(f)) ?? "box.mjs"
  let box: Box | undefined
  let started: Promise<LocalCloud> | undefined
  // the tools only this computer answers, for its agents' runs (host-tools.ts): served here, named to the Worker
  const tools = hostTools({ work: path.join(dir, "work"), agent: () => picked() })
  // the door the Worker publishes through (publish-door.ts): this host holds the device's token
  const door = o.publishToken ? publishDoor({ token: o.publishToken }) : undefined
  // the person's pick (Settings, sent by the page: POST /host/local-agent), kept in <dir>/agent.json: the AI's registry
  // id and, when a model was picked for it, that model (Settings → Your AI)
  const pickFile = path.join(dir, "agent.json")
  const pickOf = (): { id?: string; model?: string } => {
    try {
      const p = JSON.parse(readFileSync(pickFile, "utf8")) as { id?: unknown; model?: unknown }
      return { ...(typeof p.id === "string" && p.id ? { id: p.id } : {}), ...(typeof p.model === "string" && p.model ? { model: p.model } : {}) }
    } catch {
      return {}
    }
  }
  const picked = (): string => pickOf().id || DEFAULT_AGENT
  /** the agent this Mac's projects run on, and the model picked for it: the Worker sets that model on the session
   *  (run.ts localAgent), as it does for an AI connected to a cloud workspace */
  const pickedAgent = () => {
    const id = picked()
    const model = pickOf().model
    return { id, label: names[id] ?? id, ...(model ? { model } : {}) }
  }
  const names: Record<string, string> = {}
  /** the agent registered on the agent server, so a project can run on it */
  const ensureAgent = async (id: string) => {
    if (!box) throw Object.assign(new Error(osWords("raea cloud's agent server isn't running on this Mac")), { status: 503 })
    const a = await (o.resolveAgent ?? macAgent)(id)
    await registerAgent(box.agents, id, a.spawn, a.version)
    names[id] = a.name
    return { id, label: a.name }
  }
  // Ideate on this computer (host/ideate): its brain is the agent the person picked, on its lightest model; its voice
  // is raea's, on the plan their raea account pays for (account.ts: Studio's minutes (Pro types since 11-26), and raea's model while
  // there are some). Without a plan it types to their own AI
  const brain = acpBrain({
    spawn: async () => {
      const a = await (o.resolveAgent ?? macAgent)(picked())
      names[picked()] = a.name
      return a.spawn
    },
    log: (l) => console.log(`raea ideate: ${l}`),
  })
  // the live stage for a page in a webview (host/stage): the engine's own program, started by the first stage.show
  const stage = liveStage({ log: (l) => console.log(`raea stage: ${l}`) })
  const voice = accountVoice({ token: o.token ?? (async () => null), log: (l) => console.log(`raea ideate: ${l}`) })
  const cloud = () =>
    (started ??= (async () => {
      // (by its URL: import() takes no Windows path)
      const worker = await import(pathToFileURL(workerFile).href).catch((e: Error) => {
        throw Object.assign(new Error(osWords(`raea cloud's Worker isn't built for this Mac (node host/local-cloud/build.mjs): ${e.message}`)), { status: 503 })
      })
      // the agent server, with the agent the person picked registered on it; without either, projects can't run and their Bot
      // says why
      box = await startBox({ work: path.join(dir, "work"), server: boxServer, log: (l) => console.log(`raea local box: ${l}`) }).catch((e: Error) => (console.error("raea local cloud:", e.message), undefined))
      if (box) await ensureAgent(picked()).catch((e: Error) => console.error(`raea local cloud: ${picked()} can't run agents here:`, e.message))
      const c = await localCloud({ dir, worker, origin: o.origin(), box, publish: door && o.origin() ? door.env(o.origin()!) : undefined, hostTools: o.origin() ? tools.env(o.origin()!) : undefined, agentFor: pickedAgent, ideate: { complete: (b, s) => brain.complete(b, s), look: (q, s) => standIn(q, s) ?? brain.look(q, s), account: voice, agent: () => ({ name: names[picked()] ?? agentWords(picked()), model: brain.model() }) } })
      // v2's workspaces moved in, once (to the end), before the page is answered (migrate.ts): their folders are only
      // read, their files cloned. RAEA_LOCAL_MIGRATE=0 skips it (checks on a scratch local cloud); RAEA_V2_ROOT names another root
      if (process.env.RAEA_LOCAL_MIGRATE !== "0" && !movedAlready(dir)) {
        const r = await migrateV2({ cloud: c, root: process.env.RAEA_V2_ROOT ?? (await v2Root()), log: (l) => console.log(`raea local cloud: moved ${l}`) }).catch((e: Error) => (console.error("raea local cloud: moving v2's workspaces in stopped:", e.message), null))
        if (r) console.log(`raea local cloud: v2 moved in: ${r.workspaces} workspaces, ${r.projects} projects, ${r.files} files (${r.skipped.length} left out)`)
      }
      return c
    })().catch((e) => {
      started = undefined
      throw e
    }))

  // `raea show` into this Mac's own raea cloud (shown.ts); the person's answers go back to each session's inbox, looked
  // for every 3 s once the local cloud has started (never started for this alone)
  const shown = shownRoutes({ cloud, dir, root: async () => process.env.RAEA_V2_ROOT ?? (await v2Root()), log: (l) => console.log(`raea local cloud: ${l}`) })
  let looking = false
  const answers = setInterval(() => {
    if (!started || looking) return
    looking = true
    void shown
      .forward()
      .catch((e: Error) => console.error("raea local cloud: sending shown answers back:", e.message))
      .finally(() => (looking = false))
  }, 3000)
  answers.unref()

  const read = (req: IncomingMessage) =>
    new Promise<Buffer>((ok, no) => {
      const parts: Buffer[] = []
      req.on("data", (c: Buffer) => parts.push(c))
      req.on("end", () => ok(Buffer.concat(parts)))
      req.on("error", no)
    })

  async function answer(req: IncomingMessage, res: ServerResponse, pathAndQuery: string) {
    const origin = o.origin() ?? `http://${req.headers.host}`
    const h = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string" && !["host", "connection", "authorization", "cookie", "origin"].includes(k)) h.set(k, v)
    const ws = workerWs(req.headers["x-raea-workspace"] as string | undefined)
    if (ws) h.set("x-raea-workspace", ws)
    else h.delete("x-raea-workspace")
    const method = req.method ?? "GET"
    const body = method === "GET" || method === "HEAD" ? undefined : new Uint8Array(await read(req))
    const r = await (await cloud()).fetch(new Request(`${origin}${pathAndQuery}`, { method, headers: h, body }))
    let out: Buffer | Uint8Array = Buffer.from(await r.arrayBuffer())
    // a workspace made from the page: its page id, and never its key (the host holds the local cloud's)
    if (/^\/v1\/workspaces(\?|$)/.test(pathAndQuery) && r.ok && method === "POST") {
      const j = JSON.parse(out.toString("utf8")) as { id: string; key?: string }
      delete j.key
      j.id = pageWs(j.id)
      out = Buffer.from(JSON.stringify(j))
    }
    // the workspace list, in the page's ids and with the Mac's name
    if (/^\/v1\/workspaces(\?|$)/.test(pathAndQuery) && r.ok && method === "GET") {
      const j = JSON.parse(out.toString("utf8")) as { data?: { id: string; name: string }[]; current?: string }
      for (const w of j.data ?? []) {
        if (w.id === HOME) w.name = osWords("This Mac")
        w.id = pageWs(w.id)
      }
      if (j.current) j.current = pageWs(j.current)
      out = Buffer.from(JSON.stringify(j))
    }
    if (/^application\/json/.test(r.headers.get("content-type") ?? "")) out = Buffer.from(hereLinks(Buffer.from(out).toString("utf8"), origin))
    res.statusCode = r.status
    r.headers.forEach((v, k) => {
      if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) res.setHeader(k, headerSafe(k, v))
    })
    res.setHeader("content-length", out.length)
    res.end(out)
  }

  // a file link the Worker said is good (its signature and expiry): asked once, for one byte, then remembered until
  // it expires
  const good = new Map<string, number>()
  async function goodLink(signed: string): Promise<boolean> {
    const now = Date.now()
    const until = good.get(signed)
    if (until && until > now) return true
    const origin = o.origin() ?? "http://127.0.0.1"
    const r = await (await cloud()).fetch(new Request(`${origin}${signed}`, { headers: { range: "bytes=0-0" } }))
    await r.arrayBuffer().catch(() => undefined)
    if (!r.ok) return false
    if (good.size > 5000) for (const [k, v] of good) if (v <= now) good.delete(k)
    const exp = Number(new URLSearchParams(signed.split("?")[1] ?? "").get("exp")) * 1000
    good.set(signed, Math.min(Number.isFinite(exp) && exp > now ? exp : now + 60_000, now + 3_600_000))
    return true
  }

  return {
    /** a /host/local/* or /f/* request answered (true), or not this module's (false) */
    handle(req: IncomingMessage, res: ServerResponse): boolean {
      const url = req.url ?? "/"
      const fail = (e: unknown) => {
        if (res.headersSent) return res.end()
        res.statusCode = (e as { status?: number }).status ?? 500
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify({ error: { type: "api_error", message: (e as Error).message } }))
      }
      // v2's projects moved in again (Settings): only those not moved yet (one restored from the archive, one made in v2
      // since): the move is otherwise once
      // a review link anyone can open, for a file a local workspace delivered (11-25): a workspace on this computer
      // signs links only this computer can open, so the file goes on one of raea's own review links (share.ts), which
      // a plan without them refuses with its reason. The page names the file by the link it was given; the file is
      // found here, in this computer's own bucket, never by a path from the page
      if (url === `${LOCAL_PREFIX}-review`) {
        if (!o.ownPage(req) || req.method !== "POST" || !o.review) {
          res.statusCode = !o.ownPage(req) ? 403 : 405
          res.end()
          return true
        }
        const parts: Buffer[] = []
        req.on("data", (c: Buffer) => parts.push(c)).on("end", () => {
          const say = (status: number, v: unknown) => (res.writeHead(status, { "content-type": "application/json" }), res.end(JSON.stringify(v)))
          void (async () => {
            const b = JSON.parse(Buffer.concat(parts).toString("utf8") || "{}") as { link?: string; title?: string; item?: string }
            const a = asked(String(b.link ?? "").replace(/^https?:\/\/[^/]+/, ""))
            const f = a && found(dir, a)
            const file = a && f ? named(dir, a, f) : null
            if (!file) return say(404, { error: "That file isn't on this computer, or isn't a video, a still or a sound." })
            say(200, await o.review!(file, String(b.title ?? "").slice(0, 200) || "Review", typeof b.item === "string" && b.item ? b.item.slice(0, 200) : undefined))
          })().catch((e: Error) => say(500, { error: e.message }))
        })
        return true
      }
      if (url === `${LOCAL_PREFIX}-move`) {
        if (!o.ownPage(req) || req.method !== "POST") {
          res.statusCode = o.ownPage(req) ? 405 : 403
          res.end()
          return true
        }
        void cloud()
          .then(async (c) => migrateV2({ cloud: c, root: process.env.RAEA_V2_ROOT ?? (await v2Root()), log: (l) => console.log(`raea local cloud: moved ${l}`) }))
          .then((r) => {
            res.setHeader("content-type", "application/json")
            res.end(JSON.stringify(r))
          })
          .catch(fail)
        return true
      }
      // a shown project's item, for the review to draw its own view (v3/places.tsx)
      if (url.startsWith(`${LOCAL_PREFIX}-shown?`)) {
        if (!o.ownPage(req)) {
          res.statusCode = 403
          res.end()
          return true
        }
        const asked = new URL(url, "http://host").searchParams
        // a raea:// link's item: the project it became, and in which workspace
        if (asked.get("item")) {
          res.setHeader("content-type", "application/json")
          const at = shown.projectOf(asked.get("item")!, asked.get("in") ?? undefined)
          res.end(JSON.stringify(at ? { project: at.project, workspace: pageWs(at.workspace) } : null))
          return true
        }
        void shown
          .viewOf(asked.get("project") ?? "", existingProjectDir)
          .then((item) => {
            res.setHeader("content-type", "application/json")
            res.end(JSON.stringify({ item: item ?? null }))
          })
          .catch(fail)
        return true
      }
      // the agent this Mac's projects run on, picked in Settings: registered on the agent server now, so a turn never waits on it
      if (url === `${LOCAL_PREFIX}-agent`) {
        if (!o.ownPage(req) || req.method !== "POST") {
          res.statusCode = o.ownPage(req) ? 405 : 403
          res.end()
          return true
        }
        void read(req)
          .then(async (b) => {
            const body = JSON.parse(b.toString("utf8") || "{}") as { id?: unknown; model?: unknown }
            const id = String(body.id ?? "")
            if (!/^[\w.-]{1,80}$/.test(id)) throw Object.assign(new Error("name an agent by its registry id"), { status: 400 })
            // the model picked for it (Settings → Your AI): one of its model option's values when it has a model option;
            // none clears it, and the AI runs its own default model
            const model = body.model === undefined || body.model === null || body.model === "" ? undefined : body.model
            if (model !== undefined && (typeof model !== "string" || !/^[\w./:@+-]{1,160}$/.test(model))) throw Object.assign(new Error("name a model by its id"), { status: 400 })
            if (id === picked() && model === pickOf().model && box?.registered().includes(id)) return { id, label: names[id] ?? id }
            await cloud()
            const out = await ensureAgent(id)
            await writeFile(pickFile, JSON.stringify({ id, ...(model ? { model } : {}) }))
            // Ideate thinks on the agent picked: the one it had is let go
            void brain.close()
            return out
          })
          .then((j) => {
            res.setHeader("content-type", "application/json")
            res.end(JSON.stringify(j))
          })
          .catch(fail)
        return true
      }
      if (stageRoute(stage, req, res, o.ownPage(req))) return true
      if (door?.handle(req, res)) return true
      if (tools.handle(req, res, url)) return true
      if (url === LOCAL_PREFIX || url.startsWith(`${LOCAL_PREFIX}/`) || url.startsWith(`${LOCAL_PREFIX}?`)) {
        if (!o.ownPage(req)) {
          res.statusCode = 403
          res.end("not from raea.app's page")
          return true
        }
        void answer(req, res, url.slice(LOCAL_PREFIX.length) || "/").catch(fail)
        return true
      }
      // a file's signed link: no key, as on raea cloud (an <img> or a <video> reads it); and a running agent's own
      // tools (MCP at /v1/run-tools/<bot>/<token>: the token is the gate, as on raea cloud)
      if (url.startsWith("/f/") || url.startsWith("/v1/run-tools/")) {
        // a file goes from the disk it's on, in ranges, or as the small copy the page asked for (files.ts); what that
        // can't answer (a link the Worker refuses, a file that isn't here) is the Worker's to answer, as before
        void serveFile({ dir, allowed: goodLink }, req, res, url)
          .then((sent) => (sent ? undefined : answer(req, res, url)))
          .catch(fail)
        return true
      }
      return false
    },
    /** the file behind one of this host's own file links (/f/<bot>/<file id>: a local workspace's file, in its bucket),
     *  for the window's player, which opens files; undefined for any other link. Only raea.app's page asks (/host/cloud) */
    fileOf(url: string): { file: string; video: boolean } | undefined {
      let u: URL
      try {
        u = new URL(url)
      } catch {
        return undefined
      }
      const own = o.origin()
      const m = /^\/f\/([a-z0-9_-]{1,80})\/(file-[0-9a-f]{24})$/.exec(u.pathname)
      if (!own || u.origin !== new URL(own).origin || !m) return undefined
      const f = path.join(dir, "files", "bots", m[1], m[2])
      if (!existsSync(f)) return undefined
      // a file moved from v2 names its original (migrate.ts): that, while it's unchanged, so v2's light copies of it
      // (keyed by its path) are found again
      let meta: { size?: number; httpMetadata?: { contentType?: string }; customMetadata?: { source?: string } } = {}
      try {
        meta = JSON.parse(readFileSync(`${f}.r2meta.json`, "utf8"))
      } catch {
        // no metadata: the file as it is
      }
      const from = meta.customMetadata?.source
      const file = from && existsSync(from) && statSync(from).size === meta.size ? from : f
      return { file, video: (meta.httpMetadata?.contentType ?? "").startsWith("video/") }
    },
    /** the Worker's folder and whether it has started (Settings, checks) */
    dir,
    /** `raea show`'s project in v3 (shown.ts) */
    shown,
    close() {
      clearInterval(answers)
      stage.close()
      void brain.close()
      void started?.then((c) => c.close())
      box?.stop()
    },
  }
}
