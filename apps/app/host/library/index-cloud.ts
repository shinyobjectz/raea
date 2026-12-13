// The Index's copy in raea's cloud for Pro and Team (raea docs/index.feature IX10; raea-api src/library/fast.ts). After
// each run the indexer's new rows (raea index serve's rows op: each picture's or frame's vector, what it is, its
// thumbnail) go to raea-api, each thumbnail first into the person's storage, so the account's other Macs search them. A
// search on the Index page also asks the cloud with the same words' vector (serve's search with vector: true) for
// what's on the other Macs. Free, signed out, a raea-api without the routes or an indexer without the rows op: none of
// it runs, and the Index stays on this computer as before. Where the copy got to (the last row sent) is kept beside the index.
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import path from "node:path"
import type { Client } from "./api.ts"

type Answer = Record<string, unknown>
interface Ix {
  ask(b: Record<string, unknown>): Promise<Answer>
}
interface Row {
  row: number
  item: number
  t: number
  source: string
  kind: string
  name: string
  taken: number | null
  thumb: string
  vector: string
}
export interface CloudHit {
  device: string
  device_name: string
  item: string
  t: number
  kind: string
  name: string
  score: number
  thumb_url: string | null
  mine: boolean
}

/** rows read from the indexer and sent in one call */
const BATCH = 200
/** thumbnails put in storage at once */
const AT_ONCE = 8
/** how long "does this account keep a cloud index" is trusted before raea-api is asked again */
const ASK_AGAIN = 300_000

async function mapLimit<T, U>(xs: T[], n: number, f: (x: T) => Promise<U>): Promise<U[]> {
  const out: U[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    for (let i = next++; i < xs.length; i = next++) out[i] = await f(xs[i])
  }))
  return out
}

export class IndexCloud {
  private on: { ok: boolean; at: number } | null = null
  private running: Promise<number> | null = null
  private cloud: Pick<Client, "call" | "put" | "signedIn">
  private ix: Ix
  private home: () => string
  /** this computer's name as the account's other Macs see it beside a hit */
  private name: string

  constructor(cloud: Pick<Client, "call" | "put" | "signedIn">, ix: Ix, home: () => string, name = hostname().replace(/\.local$/, "")) {
    this.cloud = cloud
    this.ix = ix
    this.home = home
    this.name = name
  }

  /** Whether this account keeps the index in raea's cloud: signed in, and raea-api says its plan has room (Free: no). */
  async enabled(): Promise<boolean> {
    if (this.on && Date.now() - this.on.at < ASK_AGAIN) return this.on.ok
    let ok = false
    if (await this.cloud.signedIn()) ok = await this.cloud.call<{ cloud?: boolean }>("GET", "/v1/fast/status").then((s) => s.cloud === true, () => false)
    this.on = { ok, at: Date.now() }
    return ok
  }

  private file = () => path.join(this.home(), "cloud.json")
  /** the last row sent, and how many have been */
  state(): { after: number; sent: number } {
    try {
      const s = JSON.parse(readFileSync(this.file(), "utf8")) as { after?: unknown; sent?: unknown }
      return { after: Number.isInteger(s.after) ? (s.after as number) : -1, sent: Number(s.sent) || 0 }
    } catch {
      return { after: -1, sent: 0 }
    }
  }
  private save(s: { after: number; sent: number }) {
    const tmp = `${this.file()}.part`
    writeFileSync(tmp, JSON.stringify(s))
    renameSync(tmp, this.file())
  }

  /** Sends the rows the cloud doesn't have yet, a batch at a time; answers how many went. One at a time: a second ask
   *  while one runs gets the same answer. */
  sync(): Promise<number> {
    this.running ??= this.run().finally(() => (this.running = null))
    return this.running
  }

  private async run(): Promise<number> {
    if (!(await this.enabled())) return 0
    let { after, sent } = this.state()
    let went = 0
    for (;;) {
      // an indexer from before raea 0.1.6 has no rows op: nothing to send
      const r = await this.ix.ask({ op: "rows", after, limit: BATCH }).catch(() => null)
      const rows = (r?.rows ?? []) as Row[]
      if (!r || !rows.length) return went
      // a video's moments share its thumbnail: each file goes up once
      const files = [...new Set(rows.map((x) => x.thumb))]
      const shas = new Map(files.map((f, i) => [f, i]))
      const put = await mapLimit(files, AT_ONCE, (f) => this.cloud.put(f).catch(() => null))
      const out = rows.flatMap((x) => {
        const thumb = put[shas.get(x.thumb)!]
        return thumb ? [{ key: `${x.item}:${Math.round(x.t * 1000)}`, item: String(x.item), t: x.t, kind: x.kind, name: x.name, source: x.source, taken: x.taken ?? 0, vector: x.vector, thumb }] : []
      })
      if (out.length) {
        await this.cloud.call("POST", "/v1/fast/rows", { model: r.model, device_name: this.name, rows: out }).catch((e: { status?: number }) => {
          // the plan changed (402): asked again next time
          if (e.status === 402) this.on = { ok: false, at: Date.now() }
          throw e
        })
      }
      after = Number(r.next)
      sent += out.length
      went += out.length
      this.save({ after, sent })
    }
  }

  /** What the account's other Macs hold that looks like the query's vector (base64 f16, as the indexer answers it). */
  async search(vector: string, k: number): Promise<CloudHit[]> {
    if (!(await this.enabled())) return []
    const r = await this.cloud.call<{ hits: CloudHit[] }>("POST", "/v1/fast/search", { vector, k, others: true })
    return r.hits
  }

  /** A source taken out of the index on this computer: its rows out of the cloud too. */
  async forget(source: string): Promise<void> {
    if (await this.enabled()) await this.cloud.call("POST", "/v1/fast/forget", { source })
  }
}
