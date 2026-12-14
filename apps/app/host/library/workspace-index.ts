// raea cloud's Pro and Studio workspaces indexed on this computer (Shane's 11-24 goal: "indexing and cloud storage
// does apply to pro and studio plans albeit they embed locally on their own computer"). For each raea cloud workspace
// signed in here (cloud.ts), the host asks the API for files waiting (POST /v1/libraries/index/claim), downloads each
// one, runs this app's own indexer on it (index-file.ts: the same fragment raea's GPU makes for Enterprise, through
// fragmentOf below) and sends it back (POST /v1/libraries/index/items/:id). raea cloud writes it to the workspace's
// turbopuffer namespace, where its search finds it by what's in it. An Enterprise workspace is indexed on raea's GPU,
// a Free one not at all: the API hands this computer nothing for either.
//
// One file at a time, on a pass every few minutes and when the host starts; RAEA_CLOUD_INDEX=0 turns it off.
import { execFile } from "node:child_process"
import { createWriteStream, mkdtempSync, readFileSync, rmSync, statfsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { sha256 } from "./api.ts"
import { asDocument, f16, MODEL, texts } from "./embed.ts"
import { type Fragment, indexFile, type Kind } from "./index-file.ts"

export type JobKind = Kind | "doc"
export interface Job {
  item: string
  name: string
  kind: JobKind
  url: string
}
export type Made = { fragment: Fragment; posters: Record<string, string> }

const EVERY_MS = 3 * 60_000
/** files a workspace's pass takes before the next workspace's turn */
const PER_PASS = 20
/** a download stops short of filling the disk: this much is kept free beside it */
const KEEP_FREE = 2 * 1024 ** 3

export function workspaceIndexer(o: {
  /** cloud.ts's ask: {op: "sessions"} and {op: "renew", workspace, session} */
  ask: (b: Record<string, unknown>) => Promise<unknown>
  /** a file's fragment and posters (fragmentOf, unless a check swaps it) */
  index?: (file: string, name: string, kind: JobKind) => Promise<Made>
  fetcher?: typeof fetch
  log?: (s: string) => void
}) {
  const index = o.index ?? fragmentOf
  const get = o.fetcher ?? fetch
  const log = o.log ?? ((s: string) => console.error(`raea: cloud index: ${s}`))
  let running: Promise<{ done: number; failed: number }> | null = null
  let timer: ReturnType<typeof setInterval> | null = null

  /** a request to a workspace's API as its session, the renewed session kept */
  const call = async (api: string, ws: string, session: { s: string }, p: string, body: unknown) => {
    const r = await get(`${api}${p}`, { method: "POST", headers: { authorization: `Session ${session.s}`, "x-raea-workspace": ws, "x-requested-with": "raea-studio", "content-type": "application/json" }, body: JSON.stringify(body) })
    const renewed = r.headers.get("x-raea-session")
    if (renewed && renewed !== session.s) {
      session.s = renewed
      await o.ask({ op: "renew", workspace: ws, session: renewed }).catch(() => {})
    }
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) throw Object.assign(new Error(String((j.error as { message?: string })?.message ?? r.status)), { status: r.status })
    return j
  }

  /** one file: downloaded beside nothing else, indexed, its result (or why not) sent back */
  const one = async (api: string, ws: string, session: { s: string }, job: Job): Promise<boolean> => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "raea-cloud-index-"))
    let result: Record<string, unknown>
    try {
      const r = await get(job.url, { headers: { "user-agent": "raea-app" } })
      if (!r.ok || !r.body) result = { error: `couldn't download it: ${r.status}`, fetched: r.status }
      else {
        const size = Number(r.headers.get("content-length") ?? 0)
        const free = (() => { try { const s = statfsSync(dir); return s.bavail * s.bsize } catch { return Infinity } })()
        if (size && free - size < KEEP_FREE) {
          await r.body.cancel().catch(() => {})
          result = { error: `this computer hasn't room for it (${Math.round(size / 1024 ** 3)} GB)` }
        } else {
          const file = path.join(dir, path.basename(job.name || "file").replace(/[^\w.-]+/g, "_").slice(-120) || "file")
          await pipeline(Readable.fromWeb(r.body as never), createWriteStream(file))
          result = await index(file, job.name || "file", job.kind)
        }
      }
    } catch (e) {
      result = { error: (e as Error).message.slice(0, 400) }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const back = await call(api, ws, session, `/v1/libraries/index/items/${encodeURIComponent(job.item)}`, result)
    if (back.state !== "done") log(`${ws}: ${job.name}: ${back.why ?? back.state}`)
    return back.state === "done"
  }

  const pass = async () => {
    const out = { done: 0, failed: 0 }
    const got = (await o.ask({ op: "sessions" })) as { api?: string; sessions?: Record<string, string> }
    const api = String(got.api ?? "").replace(/\/$/, "")
    for (const [ws, s] of Object.entries(got.sessions ?? {})) {
      const session = { s }
      try {
        for (let n = 0; n < PER_PASS; n++) {
          const claimed = (await call(api, ws, session, "/v1/libraries/index/claim", { max: 1 })).data as Job[] | undefined
          if (!claimed?.length) break
          for (const job of claimed) (await one(api, ws, session, job)) ? out.done++ : out.failed++
        }
      } catch (e) {
        // signed out there, or the API without these routes: that workspace waits for the next pass
        if ((e as { status?: number }).status !== 401) log(`${ws}: ${(e as Error).message}`)
      }
    }
    if (out.done || out.failed) log(`indexed ${out.done}, failed ${out.failed}`)
    return out
  }

  return {
    /** a pass now, or the one already running */
    pass(): Promise<{ done: number; failed: number }> {
      running ??= pass().finally(() => (running = null))
      return running
    },
    start() {
      if (timer || process.env.RAEA_CLOUD_INDEX === "0") return
      void this.pass().catch((e) => log((e as Error).message))
      timer = setInterval(() => void this.pass().catch((e) => log((e as Error).message)), EVERY_MS)
      timer.unref?.()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
  }
}

const WINDOW = 1200
const MAX_WINDOWS = 24

/** a document's text: a PDF's through pdftotext, anything else read as UTF-8 */
async function textOf(file: string): Promise<string> {
  const head = readFileSync(file).subarray(0, 5).toString("latin1")
  if (head === "%PDF-") return await new Promise<string>((ok, fail) => execFile("pdftotext", ["-layout", "-q", file, "-"], { maxBuffer: 64 << 20 }, (e, out) => (e ? fail(e) : ok(out))))
  return readFileSync(file, "utf8")
}

/** the text in windows of about 1,200 characters that end at a paragraph or sentence where one is near */
export function windowsOf(text: string, size = WINDOW, max = MAX_WINDOWS): string[] {
  const t = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
  const out: string[] = []
  for (let i = 0; i < t.length && out.length < max; ) {
    let end = Math.min(t.length, i + size)
    if (end < t.length) {
      const para = t.lastIndexOf("\n\n", end)
      const stop = t.lastIndexOf(". ", end)
      end = para > i + size / 2 ? para : stop > i + size / 2 ? stop + 1 : end
    }
    const w = t.slice(i, end).trim()
    if (w) out.push(w)
    i = end
  }
  return out
}

/** a file's fragment and the posters it names (id to base64 WebP), as raea's GPU makes them for Enterprise
 *  (sdk/cloud/deploy/modal/ingest/cloud.ts): index-file.ts for video, pictures and sound, a document's text in windows */
export async function fragmentOf(file: string, name: string, kind: JobKind): Promise<Made> {
  const sha = await sha256(file)
  if (kind === "doc") {
    const words = windowsOf(await textOf(file).catch(() => ""))
    const title = path.basename(name)
    const docs = (words.length ? words : [title]).map((w) => asDocument(w, title))
    const vecs: number[][] = []
    for (let i = 0; i < docs.length; i += 16) vecs.push(...(await texts(docs.slice(i, i + 16))))
    const segments = vecs.map((v, i) => ({ i, t0: 0, t1: 0, text: words[i] ?? title, t: f16(v) }))
    return { fragment: { v: 1, model: MODEL, sha256: sha, kind: "doc" as Kind, labels: [], segments } as Fragment, posters: {} }
  }
  // index-file.ts hands what it makes to raea-api through a client: kept here instead
  const blobs = new Map<string, Buffer>()
  let n = 0
  let made: string | undefined
  const keep = {
    put: async (p: string) => {
      const id = `p${++n}`
      blobs.set(id, readFileSync(p))
      return id
    },
    call: async (_method: string, _path: string, body?: { fragment?: string }) => {
      made = body?.fragment
      return {}
    },
  }
  await indexFile(keep as never, file, name, sha, kind)
  const fragment = JSON.parse(blobs.get(made!)!.toString("utf8")) as Fragment
  const named = new Set([fragment.thumb, ...fragment.segments.map((s) => s.thumb)].filter(Boolean) as string[])
  return { fragment, posters: Object.fromEntries([...named].map((id) => [id, blobs.get(id)!.toString("base64")])) }
}
