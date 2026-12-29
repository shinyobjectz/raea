// A raea cloud workspace on this Mac: raea cloud's own Worker (built for Node from
// raea-platform by build.mjs) served by raea.app's host, so a local workspace has the same /v1 API, the same schema
// and the same pages as a cloud one. What Cloudflare gave it is made here:
//   Durable Objects (Account, Directory)   an object per name, its SQL on a SQLite file (node:sqlite), its alarm a timer
//   R2 (env.FILES)                          files under <dir>/files, their metadata beside them
//   a project's Bot                         raea cloud's own Bot, its computer the agent server on this Mac (box.ts) and
//                                           its agent the Mac's own Claude Code when the workspace connected no Claude
//   a Worker's WebSocket (fetch + upgrade)  a Node WebSocket, with no headers: the agent server then runs the agent on its own
//                                           environment (the Mac's sign-in), not a key handed over
// Everything lives under one folder (~/.raea/local-cloud by default). The host reaches it with a key of its own
// (CLOUD_DEV_TOKEN: the Worker's staff key), made once and kept in that folder; the page never sees it.

import { randomBytes } from "node:crypto"
import { createReadStream, existsSync } from "node:fs"
import { mkdir, readdir, readFile, rm, stat, writeFile, rename } from "node:fs/promises"
import path from "node:path"
import { Readable } from "node:stream"
import { DatabaseSync } from "node:sqlite"
import { cloneFile } from "../clonefile.ts"
import { osWords } from "../../src/lib/machine.ts"
import { installFixedLengthStream } from "./fixed-length.ts"
import { agentOf, turnTap } from "./turns.ts"

type Row = Record<string, unknown>
type Worker = { default: { fetch(req: Request, env: unknown, ctx: unknown): Promise<Response> }; Account: new (ctx: unknown, env: unknown) => object; Directory: new (ctx: unknown, env: unknown) => object; Bot: new (ctx: unknown, env: unknown) => object }

/** the agent server's agent offered when a workspace connected no Claude: the agent server's own command (RAEA_AGENT_CMD, "custom"),
 *  on its own environment (env {} sends no keys) */

// Two things a Worker does that Node doesn't, both installed once for the whole host when an agent server is there:
// A Worker opens a WebSocket by fetch with `upgrade: websocket` and reads res.webSocket (harness/acp.ts, to the agent server);
// Node's fetch has no such thing, so those requests open a Node WebSocket instead, without the headers (the token is
// in the URL too). Installed once, for the whole host; every other fetch is untouched.
let socketsShimmed = false
function shimSockets() {
  if (socketsShimmed) return
  socketsShimmed = true
  // a Worker hands one request's body stream on to another (the run-tools route to its Bot); Node wants that said
  // (duplex: "half"), a Worker doesn't
  const RealRequest = globalThis.Request
  globalThis.Request = class extends RealRequest {
    constructor(input: string | URL | Request, init?: RequestInit) {
      super(input, init?.body instanceof ReadableStream && !("duplex" in init) ? ({ ...init, duplex: "half" } as RequestInit) : init)
    }
  } as typeof Request
  const real = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (h.get("upgrade")?.toLowerCase() !== "websocket") return real(input, init)
    const url = String(input instanceof Request ? input.url : input).replace(/^http/, "ws")
    const ws = new WebSocket(url)
    await new Promise<void>((ok, no) => {
      ws.addEventListener("open", () => ok(), { once: true })
      ws.addEventListener("error", () => no(new Error(`couldn't open a WebSocket to ${url.split("?")[0]}`)), { once: true })
    })
    const wrapped = new WeakMap<object, (e: Event) => void>()
    // the agent server's agent socket: its turns counted as they pass, for usage statistics (turns.ts); nothing is changed
    const tap = /\/v1\/acp(\?|$)/.test(url) ? turnTap(agentOf(url)) : null
    if (tap) {
      ws.addEventListener("message", (e) => tap.got((e as MessageEvent).data))
      ws.addEventListener("close", () => tap.closed())
    }
    const webSocket = {
      accept() {},
      send: (d: string | ArrayBuffer) => (tap?.sent(d), ws.send(d)),
      close: (code?: number, reason?: string) => ws.close(code, reason),
      // a listener that throws is reported, as a Worker reports it, instead of ending the host's process
      addEventListener: (t: string, f: (e: unknown) => void) => {
        const safe = (e: Event) => {
          try {
            f(e)
          } catch (err) {
            console.error("raea local cloud: a WebSocket listener threw", err)
          }
        }
        wrapped.set(f, safe)
        ws.addEventListener(t, safe)
      },
      removeEventListener: (t: string, f: (e: unknown) => void) => ws.removeEventListener(t, wrapped.get(f) ?? (f as (e: Event) => void)),
      get readyState() {
        return ws.readyState
      },
    }
    return { status: 101, ok: false, webSocket, headers: new Headers(), text: async () => "" } as unknown as Response
  }) as typeof fetch
}

/** Durable Object storage on one SQLite file: sql.exec, the key-value calls the harness makes, and the alarm */
export function storageOn(file: string, alarm: () => Promise<void>) {
  const db = new DatabaseSync(file)
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("CREATE TABLE IF NOT EXISTS _cf_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)")
  const bind = (v: unknown[]) => v.map((x) => (x === undefined ? null : typeof x === "boolean" ? Number(x) : x instanceof ArrayBuffer ? new Uint8Array(x) : x)) as never[]
  const out = (r: Row) => {
    for (const k in r) if (r[k] instanceof Uint8Array) r[k] = (r[k] as Uint8Array).slice().buffer
    return { ...r }
  }
  const sql = {
    exec<T = Row>(q: string, ...v: unknown[]) {
      let rows: Row[]
      // several statements with nothing bound (a schema), as Cloudflare's exec runs them
      if (!v.length && q.trim().replace(/;\s*$/, "").includes(";")) {
        db.exec(q)
        rows = []
      } else rows = (db.prepare(q).all(...bind(v)) as Row[]).map(out)
      return {
        toArray: () => rows as T[],
        one: () => {
          if (rows.length !== 1) throw new Error(`Expected exactly one result from SQL query, but got ${rows.length}.`)
          return rows[0] as T
        },
        raw: () => rows.map((r) => Object.values(r)),
        [Symbol.iterator]: () => (rows as T[])[Symbol.iterator](),
        rowsRead: rows.length,
        rowsWritten: 0,
        columnNames: rows[0] ? Object.keys(rows[0]) : [],
      }
    },
    get databaseSize() {
      return existsSync(file) ? 0 : 0
    },
  }
  const kvGet = (k: string) => {
    const r = db.prepare("SELECT v FROM _cf_kv WHERE k = ?").get(k) as { v: string } | undefined
    return r ? JSON.parse(r.v) : undefined
  }
  const kvPut = (k: string, v: unknown) => void db.prepare("INSERT INTO _cf_kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").run(k, JSON.stringify(v))
  let timer: NodeJS.Timeout | undefined
  const arm = (at: number | null) => {
    clearTimeout(timer)
    timer = undefined
    if (at === null) return
    // setTimeout's longest wait is 2^31 ms; a later alarm is armed again when that one passes
    timer = setTimeout(() => {
      if (Date.now() + 5 < at) return arm(at)
      kvPut("__alarm", null)
      alarm().catch((e) => console.error("raea local cloud: an alarm", e))
    }, Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1))
    timer.unref?.()
  }
  const storage = {
    sql,
    async get(k: string | string[]) {
      if (Array.isArray(k)) return new Map(k.flatMap((x) => (kvGet(x) === undefined ? [] : [[x, kvGet(x)]])))
      return kvGet(k)
    },
    async put(k: string | Record<string, unknown>, v?: unknown) {
      if (typeof k === "string") kvPut(k, v)
      else for (const [x, y] of Object.entries(k)) kvPut(x, y)
    },
    async delete(k: string | string[]) {
      const keys = Array.isArray(k) ? k : [k]
      for (const x of keys) db.prepare("DELETE FROM _cf_kv WHERE k = ?").run(x)
      return Array.isArray(k) ? keys.length : true
    },
    async list(o: { prefix?: string } = {}) {
      const rows = db.prepare("SELECT k, v FROM _cf_kv WHERE k LIKE ? AND k != '__alarm' ORDER BY k").all(`${(o.prefix ?? "").replace(/[%_]/g, "\\$&")}%`) as { k: string; v: string }[]
      return new Map(rows.map((r) => [r.k, JSON.parse(r.v)]))
    },
    async deleteAll() {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
      for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t.name}"`)
      db.exec("CREATE TABLE IF NOT EXISTS _cf_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)")
      arm(null)
    },
    async setAlarm(at: number | Date) {
      const t = typeof at === "number" ? at : at.getTime()
      kvPut("__alarm", t)
      arm(t)
    },
    async getAlarm() {
      return (kvGet("__alarm") as number | null | undefined) ?? null
    },
    async deleteAlarm() {
      kvPut("__alarm", null)
      arm(null)
    },
    transactionSync<T>(fn: () => T): T {
      db.exec("BEGIN")
      try {
        const r = fn()
        db.exec("COMMIT")
        return r
      } catch (e) {
        db.exec("ROLLBACK")
        throw e
      }
    },
    /** after a restart: the alarm that was set, armed again */
    rearm() {
      const at = kvGet("__alarm") as number | null | undefined
      if (typeof at === "number") arm(at)
    },
    close() {
      arm(null)
      db.close()
    },
  }
  return storage
}

/** a Durable Object namespace: one object per name, made on first use, each on its own SQLite file */
function namespace(dir: string, make: (ctx: unknown) => object) {
  const live = new Map<string, { obj: Record<string, unknown>; storage: ReturnType<typeof storageOn> }>()
  const id = (name: string) => ({ name, toString: () => name, equals: (o: { name: string }) => o.name === name })
  const open = (name: string) => {
    let o = live.get(name)
    if (o) return o
    const file = path.join(dir, `${name.replace(/[^\w.-]/g, "_")}.sqlite`)
    let obj: Record<string, unknown> | undefined
    const storage = storageOn(file, async () => void (await (obj?.alarm as (() => Promise<void>) | undefined)?.call(obj)))
    const ctx = { storage, id: id(name), waitUntil: (p: Promise<unknown>) => void p?.catch?.((e) => console.error("raea local cloud:", e)), blockConcurrencyWhile: <T>(f: () => Promise<T>) => f() }
    obj = make(ctx) as Record<string, unknown>
    o = { obj, storage }
    live.set(name, o)
    storage.rearm()
    return o
  }
  return {
    idFromName: id,
    idFromString: id,
    newUniqueId: () => id(randomBytes(16).toString("hex")),
    get(i: { name: string }) {
      const { obj } = open(i.name)
      // a stub: fetch and the object's methods (Workers RPC), each answered asynchronously
      return new Proxy({}, { get: (_t, p) => (p === "then" ? undefined : (...a: unknown[]) => Promise.resolve().then(() => (obj[p as string] as (...x: unknown[]) => unknown).apply(obj, a))) })
    },
    /** every object made so far, closed */
    close() {
      for (const o of live.values()) o.storage.close()
      live.clear()
    },
    /** the object itself (tests) */
    open: (name: string) => open(name).obj,
  }
}

/** R2 on disk: <dir>/<key> holds the bytes, <dir>/<key>.r2meta.json the rest */
/** a header Node can send: a Worker's may carry any character (a file named "boards 01–09" in content-disposition),
 *  Node's only Latin-1. A filename goes as RFC 5987's filename* with a plain fallback; anything else loses the rest */
export function headerSafe(k: string, v: string): string {
  const wide = (c: string) => c.charCodeAt(0) > 0xff
  if (![...v].some(wide)) return v
  if (k === "content-disposition") {
    const name = /filename="((?:[^"\\]|\\.)*)"/.exec(v)?.[1]
    if (name) return `${v.split(";")[0]}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`
  }
  return [...v].map((c) => (wide(c) ? "_" : c)).join("")
}

// a key's name as Windows can keep it: the characters its file names can't have (and a final dot or space, which it
// drops) as %XX, and % itself, so a key comes back as it was. A name with ":" in it would otherwise be written as
// another file's hidden stream.
const WIN_NAME = /[<>:"|?*\\%]|[. ]$/g
export const diskName = (s: string) => s.replace(WIN_NAME, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
export const keyName = (s: string) => s.replace(/%([0-9a-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))

export function bucketOn(dir: string, windows = process.platform === "win32") {
  const at = (key: string) => {
    const p = path.join(dir, ...key.split("/").map((s) => s.replace(/^\.+$/, "_")).map((s) => (windows ? diskName(s) : s)))
    if (!p.startsWith(dir + path.sep)) throw new Error(`not a key: ${key}`)
    return p
  }
  type Meta = { key: string; size: number; etag: string; uploaded: number; httpMetadata?: Record<string, string>; customMetadata?: Record<string, string> }
  const meta = async (key: string): Promise<Meta | null> => JSON.parse(await readFile(`${at(key)}.r2meta.json`, "utf8").catch(() => "null"))
  const object = (m: Meta) => ({
    key: m.key,
    size: m.size,
    etag: m.etag,
    httpEtag: `"${m.etag}"`,
    uploaded: new Date(m.uploaded),
    httpMetadata: m.httpMetadata ?? {},
    customMetadata: m.customMetadata ?? {},
    version: m.etag,
    storageClass: "Standard",
    checksums: {},
    writeHttpMetadata(h: Headers) {
      const hm = m.httpMetadata ?? {}
      // Node's Headers take Latin-1 only; a Worker's R2 hands back any name (headerSafe)
      if (hm.contentType) h.set("content-type", headerSafe("content-type", hm.contentType))
      if (hm.contentDisposition) h.set("content-disposition", headerSafe("content-disposition", hm.contentDisposition))
      if (hm.contentEncoding) h.set("content-encoding", hm.contentEncoding)
      if (hm.cacheControl) h.set("cache-control", hm.cacheControl)
    },
  })
  const bytesOf = async (v: unknown): Promise<Uint8Array> => {
    if (v === null || v === undefined) return new Uint8Array()
    if (typeof v === "string") return new TextEncoder().encode(v)
    if (v instanceof Uint8Array) return v
    if (v instanceof ArrayBuffer) return new Uint8Array(v)
    if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
    if (v instanceof Blob) return new Uint8Array(await v.arrayBuffer())
    return new Uint8Array(await new Response(v as ReadableStream).arrayBuffer())
  }
  const write = async (key: string, bytes: Uint8Array, o: { httpMetadata?: Record<string, string> | Headers; customMetadata?: Record<string, string> } = {}) => {
    const p = at(key)
    await mkdir(path.dirname(p), { recursive: true })
    const tmp = `${p}.${process.pid}.part`
    await writeFile(tmp, bytes)
    await rename(tmp, p)
    const hm = o.httpMetadata instanceof Headers ? { contentType: o.httpMetadata.get("content-type") ?? undefined } : o.httpMetadata
    const m: Meta = { key, size: bytes.length, etag: randomBytes(16).toString("hex"), uploaded: Date.now(), httpMetadata: hm as Record<string, string>, customMetadata: o.customMetadata }
    await writeFile(`${p}.r2meta.json`, JSON.stringify(m))
    return object(m)
  }
  const uploads = path.join(dir, ".uploads")
  const multipart = (key: string, uploadId: string) => ({
    key,
    uploadId,
    async uploadPart(n: number, v: unknown) {
      const b = await bytesOf(v)
      await mkdir(path.join(uploads, uploadId), { recursive: true })
      await writeFile(path.join(uploads, uploadId, String(n)), b)
      return { partNumber: n, etag: `${uploadId}-${n}` }
    },
    async complete(parts: { partNumber: number }[]) {
      const o = JSON.parse(await readFile(path.join(uploads, uploadId, "opts.json"), "utf8").catch(() => "{}"))
      const chunks = await Promise.all([...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => readFile(path.join(uploads, uploadId, String(p.partNumber)))))
      const r = await write(key, Buffer.concat(chunks), o)
      await rm(path.join(uploads, uploadId), { recursive: true, force: true })
      return r
    },
    async abort() {
      await rm(path.join(uploads, uploadId), { recursive: true, force: true })
    },
  })
  return {
    async head(key: string) {
      const m = await meta(key)
      return m ? object(m) : null
    },
    async get(key: string, o: { range?: { offset?: number; length?: number; suffix?: number } | Headers } = {}) {
      const m = await meta(key)
      if (!m) return null
      let start = 0
      let end = m.size - 1
      const r = o.range instanceof Headers ? undefined : o.range
      if (r?.suffix !== undefined) start = Math.max(0, m.size - r.suffix)
      else if (r) {
        start = r.offset ?? 0
        if (r.length !== undefined) end = Math.min(end, start + r.length - 1)
      }
      const read = () => (m.size ? createReadStream(at(key), { start, end }) : Readable.from([]))
      const body = Readable.toWeb(read()) as ReadableStream
      const all = async () => new Uint8Array(await new Response(Readable.toWeb(read()) as ReadableStream).arrayBuffer())
      return {
        ...object(m),
        body,
        bodyUsed: false,
        range: r ? { offset: start, length: end - start + 1 } : undefined,
        arrayBuffer: async () => (await all()).slice().buffer,
        bytes: all,
        text: async () => new TextDecoder().decode(await all()),
        json: async () => JSON.parse(new TextDecoder().decode(await all())),
        blob: async () => new Blob([await all()]),
      }
    },
    /** a file on this Mac put at key as a clone (host/clonefile.ts: an APFS clone shares its blocks, so it costs no
     *  space), with the metadata a put writes: how the migration (migrate.ts) files a v2 render without a second copy */
    async adopt(key: string, file: string, o: { httpMetadata?: Record<string, string>; customMetadata?: Record<string, string> } = {}) {
      const p = at(key)
      await mkdir(path.dirname(p), { recursive: true })
      cloneFile(file, p)
      const m: Meta = { key, size: (await stat(p)).size, etag: randomBytes(16).toString("hex"), uploaded: Date.now(), httpMetadata: o.httpMetadata, customMetadata: o.customMetadata }
      await writeFile(`${p}.r2meta.json`, JSON.stringify(m))
      return object(m)
    },
    async put(key: string, v: unknown, o: { httpMetadata?: Record<string, string> | Headers; customMetadata?: Record<string, string> } = {}) {
      return write(key, await bytesOf(v), o)
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        await rm(at(k), { force: true })
        await rm(`${at(k)}.r2meta.json`, { force: true })
      }
    },
    async list(o: { prefix?: string; limit?: number; cursor?: string; delimiter?: string } = {}) {
      const keys: string[] = []
      const walk = async (d: string) => {
        for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
          const p = path.join(d, e.name)
          if (e.isDirectory()) {
            if (e.name !== ".uploads") await walk(p)
          } else if (e.name.endsWith(".r2meta.json")) keys.push(path.relative(dir, p.slice(0, -".r2meta.json".length)).split(path.sep).map((s) => (windows ? keyName(s) : s)).join("/"))
        }
      }
      await walk(dir)
      const prefix = o.prefix ?? ""
      let all = keys.filter((k) => k.startsWith(prefix)).sort()
      const delimited = new Set<string>()
      if (o.delimiter) {
        all = all.filter((k) => {
          const i = k.indexOf(o.delimiter!, prefix.length)
          if (i < 0) return true
          delimited.add(k.slice(0, i + o.delimiter!.length))
          return false
        })
      }
      const from = o.cursor ? Number(o.cursor) : 0
      const limit = Math.min(o.limit ?? 1000, 1000)
      const page = all.slice(from, from + limit)
      const objects = (await Promise.all(page.map(meta))).filter((m): m is Meta => !!m).map(object)
      const truncated = from + limit < all.length
      return { objects, truncated, cursor: truncated ? String(from + limit) : undefined, delimitedPrefixes: [...delimited] }
    },
    async createMultipartUpload(key: string, o: unknown = {}) {
      const id = randomBytes(12).toString("hex")
      await mkdir(path.join(uploads, id), { recursive: true })
      await writeFile(path.join(uploads, id, "opts.json"), JSON.stringify(o))
      return multipart(key, id)
    },
    resumeMultipartUpload: (key: string, id: string) => multipart(key, id),
  }
}

/** a project's bot when there's no agent server to run it on (it didn't start): every call answered so */
class NoBot {
  async fetch() {
    return Response.json({ error: { type: "api_error", message: osWords("This Mac has no computer for its agents: raea cloud's agent server didn't start (see the host's log).") } }, { status: 503 })
  }
}

export interface LocalCloud {
  /** the Worker's answer to a request (the host adds the key: callers never hold it) */
  fetch(req: Request): Promise<Response>
  /** the folder it keeps everything in */
  dir: string
  /** its R2 bucket (files on disk: bucketOn) */
  files: ReturnType<typeof bucketOn>
  /** the host's own origin, where its file links are served */
  origin?: string
  close(): void
}

/** What the Account's /v1/internal/agent answers on this Mac: the agent this Mac's person picked (serve.ts: agentFor),
 *  when it's registered on the agent server, with the model picked for it (Settings → Your AI). The Worker sets that
 *  model on the session (session/set_config_option), as it does with an AI connected to a cloud workspace; without it the
 *  AI runs its own default model. */
export function localAgent(pick: { id: string; label: string; model?: string } | undefined, registered: string[]) {
  if (!pick || !registered.includes(pick.id)) return undefined
  return { id: pick.id, env: {} as Record<string, string>, home: "mac", label: osWords(`${pick.label} on this Mac`), ...(pick.model ? { model: pick.model } : {}) }
}

/** raea cloud's Worker on this Mac, its state under dir; worker is out/worker.mjs's module (build.mjs) */
export async function localCloud(o: {
  dir: string
  worker: Worker
  origin?: string
  box?: { url: string; token: string; work: string; registered(): string[] }
  /** raea cloud's way to raea-api for publishing: this host's door and its key for this run (publish-door.ts) */
  publish?: { api: string; key: string }
  /** the tools only this computer answers (host-tools.ts), which the Worker gives every run (raea cloud's bot.ts) */
  hostTools?: { HOST_MCP_URL: string; HOST_MCP_TOKEN: string }
  /** the agent this Mac's projects run on, by its registry id and name, and the model picked for it (serve.ts: the person's pick) */
  agentFor?: () => { id: string; label: string; model?: string } | undefined
  /** Ideate here (host/ideate): the person's own AI as its brain, and their raea account as its voice's meter (raea
   *  cloud's harness/voice-minutes.ts VoiceMeter; ideate/account.ts) */
  ideate?: { complete(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response>; look?(question: string, signal?: AbortSignal): Promise<string>; account?: ReturnType<typeof import("../ideate/account.ts").accountVoice>; agent?(): { name: string; model?: string } }
}): Promise<LocalCloud> {
  installFixedLengthStream()
  await mkdir(o.dir, { recursive: true })
  const keyFile = path.join(o.dir, "key")
  let key = (await readFile(keyFile, "utf8").catch(() => "")).trim()
  if (!key) {
    key = `rlc_${randomBytes(24).toString("base64url")}`
    await writeFile(keyFile, key, { mode: 0o600 })
  }
  await stat(o.dir)
  const env: Record<string, unknown> = {
    CLOUD_DEV_TOKEN: key,
    FILES: bucketOn(path.join(o.dir, "files")),
  }
  if (o.ideate) env.VOICE_LOCAL = o.ideate
  if (o.publish) Object.assign(env, { PUBLISH_API: o.publish.api, PUBLISH_KEY: o.publish.key })
  if (o.hostTools) Object.assign(env, o.hostTools)
  // the agent server a project's agent works on (box.ts), as an agent VM is reached in the cloud
  if (o.box) Object.assign(env, { RAEA_CLOUD_URL: o.box.url, RAEA_CLOUD_TOKEN: o.box.token, RAEA_CLOUD_WORK: o.box.work })
  await mkdir(path.join(o.dir, "files"), { recursive: true })
  for (const d of ["account", "directory", "bot"]) await mkdir(path.join(o.dir, d), { recursive: true })
  const accounts = namespace(path.join(o.dir, "account"), (ctx) => new o.worker.Account(ctx, env))
  const directory = namespace(path.join(o.dir, "directory"), (ctx) => new o.worker.Directory(ctx, env))
  // the Account's answer to "which agent does this bot run" (/v1/internal/agent): with no Claude connected in the
  // workspace, the one this Mac's person picked (o.agentFor), when it's registered on the agent server (box.ts)
  env.ACCOUNT = {
    ...accounts,
    get(id: { name: string }) {
      const stub = accounts.get(id) as { fetch(r: Request): Promise<Response> } & Record<string, unknown>
      return new Proxy(stub, {
        get: (t, p) =>
          p !== "fetch"
            ? t[p as string]
            : async (req: Request) => {
                const r = await t.fetch(req)
                if (!o.box || new URL(req.url).pathname !== "/v1/internal/agent" || !r.ok) return r
                const j = (await r.clone().json()) as { agent?: unknown }
                const agent = localAgent(o.agentFor?.(), o.box.registered())
                if (j.agent || !agent) return r
                return Response.json({ agent })
              },
      })
    },
  }
  env.DIRECTORY = directory
  if (o.box) {
    shimSockets()
    env.BOT = namespace(path.join(o.dir, "bot"), (ctx) => new o.worker.Bot(ctx, env))
  } else {
    const bot = new NoBot()
    env.BOT = { idFromName: (n: string) => ({ name: n, toString: () => n }), idFromString: (n: string) => ({ name: n, toString: () => n }), get: () => bot }
  }
  const ctx = { waitUntil: (p: Promise<unknown>) => void p?.catch?.((e) => console.error("raea local cloud:", e)), passThroughOnException() {}, props: {} }
  return {
    dir: o.dir,
    files: env.FILES as ReturnType<typeof bucketOn>,
    fetch(req: Request) {
      const h = new Headers(req.headers)
      h.set("authorization", `Bearer ${key}`)
      return o.worker.default.fetch(new Request(req, { headers: h }), env, ctx)
    },
    origin: o.origin,
    close() {
      accounts.close()
      directory.close()
      ;(env.BOT as { close?: () => void }).close?.()
    },
  }
}
