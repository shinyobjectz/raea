// Index's fast pass for the page (raea docs/index.feature IX11-IX13): `raea index serve` kept running, one JSON ask a
// line each way (raea systems/index/src/serve.rs). The page asks through POST /host/index ({op: add|search|similar|
// status|remove|stop|warm|reveal|drive|drive-connect|drive-pick|drive-picked, ...}), follows progress on GET /host/index/events (server-sent events: progress, error,
// ready), and draws thumbnails from GET /host/index/thumb?id=N. On Free everything stays on this computer; on Pro and Team
// the rows and thumbnails are also copied to raea's cloud (index-cloud.ts, IX10), never the media.
import { execFile, spawn, type ChildProcess } from "node:child_process"
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir } from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"
import { openCmd, revealCmd, type Cmd } from "../os-open.ts"
import type { Client } from "./api.ts"
import { dressHit, driveFileOf, driveHomeReal, drivePage, dropDriveFolder, pullPicked, type Picked } from "./drive-index.ts"
import type { IndexCloud } from "./index-cloud.ts"
import { osWords } from "../../src/lib/machine.ts"

type Answer = Record<string, unknown>
type Waiter = { ok: (a: Answer) => void; no: (e: Error) => void; timer: NodeJS.Timeout }

/** How long an ask waits for its answer: a first search loads the text tower (about 2 s), an add answers at once. */
const PATIENCE = 60_000
/** how many events the log keeps for long polls: about a minute and a half of batches going in */
const LOG = 500
/** how long a long poll with nothing new waits before it answers none, so the page asks again */
const HOLD = 25_000

/** The program that serves the index: RAEA_INDEX_BIN (a bare build of the crate's `fast` example, for development),
 *  else raea (RAEA_BIN, else the one on PATH) with `index serve`. */
export function serveCommand(env = process.env): { cmd: string; args: string[] } {
  if (env.RAEA_INDEX_BIN) return { cmd: env.RAEA_INDEX_BIN, args: ["serve"] }
  return { cmd: env.RAEA_BIN ?? "raea", args: ["index", "serve"] }
}

export class FastIndex {
  private child?: ChildProcess
  private seq = 0
  private waiting = new Map<number, Waiter>()
  private listeners = new Set<(ev: Answer) => void>()
  /** the latest progress per source, for a page that opens mid-run */
  latest = new Map<string, Answer>()
  home?: string
  private lastError?: string
  private command: () => { cmd: string; args: string[] }

  constructor(command = () => serveCommand()) {
    this.command = command
  }

  private start() {
    if (this.child && this.child.exitCode === null && !this.child.killed) return this.child
    const { cmd, args } = this.command()
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env })
    this.child = child
    const lines = createInterface({ input: child.stdout! })
    lines.on("line", (line) => this.take(line))
    let err = ""
    child.stderr!.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-2000)))
    const gone = (why: string) => {
      if (this.child !== child) return
      this.child = undefined
      this.lastError = why
      for (const [, w] of this.waiting) (clearTimeout(w.timer), w.no(new Error(why)))
      this.waiting.clear()
      this.emit({ ev: "error", message: why })
    }
    child.on("error", (e) => gone(`the indexer couldn't start (${cmd}): ${e.message}`))
    child.on("exit", (code) => gone(`the indexer stopped (${code ?? "signal"})${err.trim() ? `: ${err.trim().split("\n").pop()}` : ""}`))
    return child
  }

  private take(line: string) {
    let v: Answer
    try {
      v = JSON.parse(line) as Answer
    } catch {
      return
    }
    if (typeof v.id === "number" && this.waiting.has(v.id)) {
      const w = this.waiting.get(v.id)!
      this.waiting.delete(v.id)
      clearTimeout(w.timer)
      if (typeof v.error === "string") w.no(new Error(v.error))
      else w.ok(v)
      return
    }
    if (v.ev === "ready" && typeof v.home === "string") this.home = v.home
    if (v.ev === "progress" && typeof v.source === "string") this.latest.set(v.source, v)
    if (v.ev) this.emit(v)
  }

  /** the events as a numbered log, for a page that long-polls them (indexEvents ?after=N) */
  private log: { n: number; ev: Answer }[] = []
  private n = 0

  private emit(ev: Answer) {
    this.log.push({ n: ++this.n, ev })
    if (this.log.length > LOG) this.log.splice(0, this.log.length - LOG)
    for (const f of this.listeners) f(ev)
  }

  /** The events after the `after`th, and the number to ask from next. A page that just opened (after 0), or that
   *  missed some (they've left the log), gets each source's latest progress instead, as the stream starts. */
  since(after: number): { events: Answer[]; next: number } {
    const oldest = this.log[0]?.n ?? this.n + 1
    if (after <= 0 || after > this.n || after < oldest - 1) return { events: [...this.latest.values()], next: this.n }
    return { events: this.log.filter((e) => e.n > after).map((e) => e.ev), next: this.n }
  }

  /** One ask, answered by the indexer (its `id` is ours). */
  ask(body: Record<string, unknown>): Promise<Answer> {
    const child = this.start()
    const id = ++this.seq
    return new Promise((ok, no) => {
      const timer = setTimeout(() => (this.waiting.delete(id), no(new Error(`the indexer didn't answer ${String(body.op)} in time`))), PATIENCE)
      this.waiting.set(id, { ok, no, timer })
      child.stdin!.write(`${JSON.stringify({ ...body, id })}\n`)
    })
  }

  /** Progress as it comes, for the page's event stream; returns the unsubscribe. Starts the indexer, so a page that
   *  opens the Index sees the run it left. */
  follow(f: (ev: Answer) => void): () => void {
    this.start()
    return this.listen(f)
  }

  /** The events while the indexer runs, without starting it (the cloud copy, which waits for runs to end). */
  listen(f: (ev: Answer) => void): () => void {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }

  /** An item's thumbnail: home/thumbs/<id % 256>/<id>.jpg, as the store writes it. */
  thumbOf(id: number): string | undefined {
    if (!this.home || !Number.isInteger(id) || id < 0) return undefined
    return path.join(this.home, "thumbs", String(id % 256), `${id}.jpg`)
  }

  stop() {
    this.child?.kill()
    this.child = undefined
  }

  get running() {
    return !!this.child && this.child.exitCode === null && !this.child.killed
  }

  get error() {
    return this.lastError
  }
}

export const fastIndex = new FastIndex()

/** The index's folder, where the store opens it (raea systems/index store.rs): RAEA_INDEX_HOME, else
 *  ~/.raea/library/fast. */
export function indexHome(env = process.env): string {
  return env.RAEA_INDEX_HOME || path.join(homedir(), ".raea", "library", "fast")
}

/** Whether the index holds anything: a model's vectors file (<model>.f16) with rows in it. */
export function hasRows(dir = indexHome()): boolean {
  try {
    return readdirSync(dir).some((f) => f.endsWith(".f16") && statSync(path.join(dir, f)).size > 0)
  } catch {
    return false
  }
}

/** The bytes the index keeps on this computer: its database, each model's vectors and the thumbnails (IX11). */
export async function storedBytes(dir = indexHome()): Promise<number> {
  let n = 0
  const walk = async (d: string): Promise<void> => {
    const es = await readdir(d, { withFileTypes: true }).catch(() => [])
    await Promise.all(es.map((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? stat(path.join(d, e.name)).then((s) => void (n += s.size), () => {}) : undefined)))
  }
  await walk(dir)
  return n
}

const runCmd = (c: Cmd) => new Promise<void>((ok, no) => execFile(c.bin, c.args, (err) => (err && !(c.anyExit && typeof err.code === "number") ? no(err) : ok())))

type Opts = { home?: string; run?: (c: Cmd) => Promise<unknown>; platform?: NodeJS.Platform; cloud?: Pick<Client, "call" | "signedIn">; fetch?: typeof fetch; copy?: IndexCloud }

/** POST /host/index: the ask, answered by the indexer. status also says this computer's home folder (for the page's usual
 *  folders), the cloud drives mounted on it (cloudDrives), the bytes the index keeps (storedBytes), where picked
 *  Google Drive files are kept (drive) and, on Pro and Team, the copy in raea's cloud (cloud: {sent}). A search with
 *  ifAny (the Library's Search, which asks the Index beside the libraries) answers none without starting the indexer
 *  when nothing was ever indexed, so a Mac that never switched a source on doesn't run it. A search with cloud (the
 *  Index page's) also asks raea's cloud for what the account's other Macs hold (searchCloud). reveal {locator} shows an
 *  indexed file in the file manager (revealItem); the drive asks pick files from Google Drive into the index
 *  (askDrive). Hits on a picked Drive file carry its name and its page. */
export async function askIndex(b: Record<string, unknown>, ix = fastIndex, o: Opts = {}): Promise<Answer> {
  const home = o.home ?? indexHome()
  if (b.op === "search" && b.ifAny && !ix.running && !hasRows(home)) return { hits: [], rows: 0 }
  if (b.op === "reveal") return revealItem(String(b.locator ?? ""), ix, o)
  if (typeof b.op === "string" && b.op.startsWith("drive")) return askDrive(b, ix, o, home)
  const copy = o.copy
  const others = b.op === "search" && b.cloud === true && copy && (await copy.enabled())
  const ask: Record<string, unknown> = { ...b, ...(others ? { vector: true } : {}) }
  delete ask.ifAny
  delete ask.cloud
  // a picked Drive's folder goes with its source: its thumbnails are raea's own, kept only for the index
  const gone = b.op === "remove" ? ((await ix.ask({ op: "status" })).sources as { id: string; root: string }[] | undefined)?.find((s) => s.id === b.source || s.root === b.source) : undefined
  const a = await ix.ask(ask)
  if (gone) {
    dropDriveFolder(home, gone.root)
    // and its rows out of raea's cloud; the index here is gone already, so a cloud that can't be reached says so
    if (copy) await copy.forget(gone.id).catch((e: Error) => void (a.cloudError = e.message))
  }
  if (Array.isArray(a.hits)) a.hits = (a.hits as { locator: string; name: string }[]).map((h) => dressHit(home, h))
  if (others && typeof a.vector === "string") await searchCloud(a, copy, Number(b.k) || 60)
  delete a.vector
  if (b.op !== "status") return a
  // a run that ended while no page asked is copied now; one at a time, so asking often costs nothing
  if (copy) void copy.sync().catch(() => {})
  const cloud = copy && (await copy.enabled()) ? { sent: copy.state().sent } : null
  return { ...a, userHome: homedir(), clouds: cloudDrives(), stored: await storedBytes(typeof a.home === "string" ? a.home : home), drive: driveHomeReal(home), cloud }
}

/** The account's other Macs' hits from raea's cloud, put among this computer's by score. Each says which Mac it's on and
 *  carries a thumbnail URL from raea's storage; it can't be opened or asked "more like" from here (the file is on that
 *  Mac), so its item is negative and its locator names the Mac. A picture this Mac has too (iCloud Photos or iCloud
 *  Drive on both Macs) is shown once, as this computer's: the same picture has the same vector, so the same name and moment
 *  at the same score is the same picture. A cloud that doesn't answer leaves this computer's hits as they are, and says why. */
async function searchCloud(a: Answer, copy: IndexCloud, k: number) {
  const mine = (a.hits ?? []) as { score: number; name: string; t: number }[]
  try {
    const found = await copy.search(a.vector as string, k)
    // f16 vectors both ways: the same picture's two scores differ by well under 0.002
    const theirs = found.filter((h) => !mine.some((m) => m.name === h.name && Math.abs(m.t - h.t) < 0.05 && Math.abs(m.score - h.score) < 0.002))
    a.cloudSame = found.length - theirs.length
    const hits = theirs.map((h, i) => ({
      item: -(i + 1), score: h.score, t: h.t, source: `cloud:${h.device}`, kind: h.kind, name: h.name,
      locator: `cloud:${h.device}:${h.item}`, mac: h.device_name || "another Mac", thumb: h.thumb_url,
    }))
    a.hits = [...mine, ...hits].sort((x, y) => y.score - x.score).slice(0, Math.max(k, mine.length))
    a.cloudHits = hits.length
  } catch (e) {
    a.cloudError = (e as Error).message
  }
}

/** Google Drive into the Index: whether this computer is signed in to raea and which Drives it has connected (drive),
 *  connecting one in the browser (drive-connect), Google's Picker opened there (drive-pick {connection}), and what was
 *  picked collected (drive-picked {connection, state}: {files: null} while the person picks, then the picked files'
 *  thumbnails kept and their folder put in the index, drive-index.ts pullPicked). Free can do it: nothing is kept in
 *  raea's cloud. */
async function askDrive(b: Record<string, unknown>, ix: FastIndex, o: Opts, home: string): Promise<Answer> {
  const cloud = o.cloud
  if (!cloud) throw new Error("Google Drive needs raea's account on this computer.")
  const id = encodeURIComponent(typeof b.connection === "string" ? b.connection : "")
  switch (b.op) {
    case "drive": {
      if (!(await cloud.signedIn())) return { signedIn: false, connections: [] }
      const r = await cloud.call<{ connections: { id: string; provider: string; name: string | null; broken: unknown }[] }>("GET", "/v1/connections")
      return { signedIn: true, connections: r.connections.filter((c) => c.provider === "drive" && !c.broken).map((c) => ({ id: c.id, name: c.name })) }
    }
    case "drive-connect":
      return cloud.call("POST", "/v1/connections/drive/start", {})
    case "drive-pick":
      return cloud.call("POST", `/v1/connections/${id}/pick`, {})
    case "drive-picked": {
      const r = await cloud.call<{ files: Picked[] | null }>("GET", `/v1/connections/${id}/picks/${encodeURIComponent(typeof b.state === "string" ? b.state : "")}`)
      if (!r.files) return { files: null }
      const p = await pullPicked(cloud, home, String(b.connection), r.files, { fetch: o.fetch, platform: o.platform })
      const added = p.added + p.kept > 0 ? await ix.ask({ op: "add", path: p.folder }) : null
      return { files: r.files.length, added: p.added, kept: p.kept, skipped: p.skipped, root: added?.root ?? null }
    }
  }
  throw new Error(`no op ${String(b.op)}`)
}

/** Shows an indexed file in Finder (Explorer, Files): only a file inside one of the index's own folders, which is
 *  why it isn't /host/media-file's reveal (that one reaches the feed's media only). A Photos asset has no file here.
 *  A file kept only in iCloud is shown where it is, not downloaded. A picked Google Drive file opens its page in
 *  Drive, where the file is (here there's only its thumbnail). */
export async function revealItem(file: string, ix = fastIndex, o: Opts = {}): Promise<Answer> {
  const quiet = process.env.RAEA_NO_OPEN === "1"
  const drive = driveFileOf(o.home ?? indexHome(), file)
  if (drive) {
    if (!quiet) await (o.run ?? runCmd)(openCmd(drivePage(drive.id), o.platform))
    return { opened: !quiet, web: drivePage(drive.id) }
  }
  const { sources, home } = (await ix.ask({ op: "status" })) as { sources?: { kind: string; root: string }[]; home?: string }
  // or the index's own folder (Settings → Index's "Show in Finder")
  const inside = file === home || (sources ?? []).some((s) => s.kind === "folder" && file.startsWith(s.root.endsWith(path.sep) ? s.root : s.root + path.sep))
  if (!path.isAbsolute(file) || file.split(path.sep).includes("..") || !inside || !existsSync(file)) throw new Error(osWords("that file isn't in the Index on this Mac"))
  if (!quiet) await (o.run ?? runCmd)(revealCmd(file, o.platform))
  return { opened: !quiet, file }
}

/** The cloud drives whose apps mount them on this Mac (~/Library/CloudStorage: Google Drive for desktop, Dropbox,
 *  OneDrive, Box), each a folder source; their online-only files stay out until they're on the Mac (raea index). */
export function cloudDrives(home = homedir()): { label: string; path: string }[] {
  const dir = path.join(home, "Library", "CloudStorage")
  const names: Record<string, string> = { GoogleDrive: "Google Drive", Dropbox: "Dropbox", OneDrive: "OneDrive", Box: "Box" }
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => ({ label: names[e.name.split("-")[0]] ?? e.name, path: path.join(dir, e.name) }))
  } catch {
    return []
  }
}

/** GET /host/index/events: server-sent progress, the latest per source first. */
export async function indexEvents(req: IncomingMessage, res: ServerResponse, ix = fastIndex, hold = HOLD) {
  const q = new URL(req.url ?? "", "http://x").searchParams
  if (q.has("after")) {
    // raea's window has no EventSource and its fetch answers a response whole (blitz/globals.ts PolledEventSource
    // asks ?after=N): a long poll, the events after N as JSON once there are any, or none after `hold`. Before this the
    // stream never finished there, so in raea.app the count, the rate and the wall never moved
    const after = Math.max(0, Number(q.get("after")) || 0)
    let got = ix.since(after)
    if (!got.events.length)
      await new Promise<void>((ok) => {
        const t = setTimeout(done, hold)
        const off = ix.follow(() => done())
        function done() {
          clearTimeout(t)
          off()
          ok()
        }
        req.on("close", done)
      })
    else ix.follow(() => {})() // the indexer started, as the stream starts it
    if (!got.events.length) got = ix.since(after)
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" })
    return void res.end(JSON.stringify(got))
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
  const send = (ev: Answer) => res.write(`data: ${JSON.stringify(ev)}\n\n`)
  for (const ev of ix.latest.values()) send(ev)
  const off = ix.follow(send)
  const beat = setInterval(() => res.write(": beat\n\n"), 15_000)
  req.on("close", () => (off(), clearInterval(beat)))
}

/** GET /host/index/thumb?id=N */
export function indexThumb(req: IncomingMessage, res: ServerResponse, ix = fastIndex) {
  const id = Number(new URL(req.url ?? "", "http://x").searchParams.get("id"))
  const file = ix.thumbOf(id)
  if (!file || !existsSync(file)) {
    res.writeHead(404)
    return void res.end("no thumbnail")
  }
  res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" })
  createReadStream(file).pipe(res)
}
