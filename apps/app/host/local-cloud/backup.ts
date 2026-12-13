// A local workspace's backup (11-29). Since v3 a local workspace's projects and files live in this computer's own
// raea cloud (home.ts: a database or two and a files/ folder laid out as cloud storage is), and nothing copied them
// anywhere: a lost or replaced computer lost every local project. Here they go to the person's own storage in raea's
// cloud, as ordinary files by content hash (keep.ts store: counted against the plan like any other, a file already
// there never sent again), with one more file, the manifest, naming every file's path and hash. raea's API keeps which
// manifest is a device's newest (POST /v1/storage/backups), which is how another computer finds it.
//
//   backup   every file under the work folder but its secrets and what is made again (SKIP); a database is copied
//            whole first (VACUUM INTO), so what is sent is one moment of it, not a file being written
//   restore  a manifest's files into an empty folder, each checked against its hash as it lands; nothing the app has
//            open is touched. The folder becomes the work folder at the next start (restoreIfAsked, as home.ts moves
//            one), and what was there is kept beside it, never deleted
//
// What was hashed and what was sent is remembered (~/.raea/local-backup.json), so a second backup reads and sends
// only what changed.
import { createHash } from "node:crypto"
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { DatabaseSync } from "node:sqlite"
import { readPrefs, writePref } from "../app-prefs.ts"
import { sha256, store } from "../keep.ts"
import { workHome } from "./home.ts"

export interface Entry {
  path: string
  size: number
  sha256: string
}
export interface Manifest {
  v: 1
  made_at: number
  name: string
  files: Entry[]
}
export interface Last {
  at: number
  manifest: string
  files: number
  bytes: number
  /** bytes this backup had to send (the rest was in storage already) */
  sent: number
  /** whether raea's API took the pointer another computer finds it by (an API from before 11-29 has no such route) */
  listed: boolean
}
interface State {
  hashed: Record<string, { size: number; mtime: number; sha256: string }>
  sent: string[]
  last?: Last
}

export const STATE_FILE = () => process.env.RAEA_BACKUP_FILE ?? path.join(os.homedir(), ".raea", "local-backup.json")
const AT_ONCE = 3
const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`)

/** What a backup leaves out: this computer's own signing key, its agents' registrations (written each start), a
 *  database's journals (the copy sent is whole without them), and files half written. */
export const skipped = (rel: string) => rel === "key" || rel.startsWith("agents/") || /\.sqlite-(wal|shm)$/.test(rel) || /\.part$/.test(rel) || path.posix.basename(rel).startsWith(".raea-")

/** every file under `home` a backup holds, by its path with forward slashes */
export function listed(home: string): string[] {
  const out: string[] = []
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(d, e.name), r)
      else if (e.isFile() && !skipped(r)) out.push(r)
    }
  }
  if (existsSync(home)) walk(home, "")
  return out.sort()
}

function readState(file = STATE_FILE()): State {
  try {
    const s = JSON.parse(readFileSync(file, "utf8")) as Partial<State>
    return { hashed: s.hashed ?? {}, sent: s.sent ?? [], last: s.last }
  } catch {
    return { hashed: {}, sent: [] }
  }
}
function writeState(s: State, file = STATE_FILE()) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.part`, JSON.stringify(s))
  renameSync(`${file}.part`, file)
}
export const lastBackup = (file = STATE_FILE()) => readState(file).last

async function api<T>(base: string, token: string, method: string, route: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await fetch(`${base}${route}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) })
  return { status: r.status, body: (await r.json().catch(() => ({}))) as T }
}

/** a database as one moment of itself, in `tmp`: SQLite's own copy; the file as it is when SQLite won't (not a database) */
function snapshot(file: string, tmp: string): string {
  const to = path.join(tmp, `${createHash("sha1").update(file).digest("hex")}.sqlite`)
  try {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      db.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`)
    } finally {
      db.close()
    }
    return to
  } catch {
    rmSync(to, { force: true })
    return file
  }
}

export interface Progress {
  phase: "reading" | "sending" | "listing" | "fetching"
  files: number
  ofFiles: number
  bytes: number
  ofBytes: number
}

/** This computer's local workspaces sent to the person's storage. Throws, in words, when the plan has no room. */
export async function backup(o: { api: string; token: string; home?: string; name?: string; stateFile?: string; progress?: (p: Progress) => void; send?: typeof store }): Promise<Last> {
  const home = o.home ?? workHome()
  const state = readState(o.stateFile)
  const sent = new Set(state.sent)
  const tmp = await mkdtemp(path.join(os.tmpdir(), "raea-backup-"))
  try {
    // 1. what is there, and each file's hash (kept from last time while its size and time are the same)
    const rels = listed(home)
    const from = new Map<string, string>()
    const entries: Entry[] = []
    const hashed: State["hashed"] = {}
    for (const [i, rel] of rels.entries()) {
      const file = path.join(home, ...rel.split("/"))
      const src = rel.endsWith(".sqlite") ? snapshot(file, tmp) : file
      let st
      try {
        st = statSync(src)
      } catch {
        continue // gone while this ran (a render replaced)
      }
      const had = src === file ? state.hashed[rel] : undefined
      const sha = had && had.size === st.size && had.mtime === st.mtimeMs ? had.sha256 : await sha256(src)
      if (src === file) hashed[rel] = { size: st.size, mtime: st.mtimeMs, sha256: sha }
      entries.push({ path: rel, size: st.size, sha256: sha })
      from.set(sha, src)
      o.progress?.({ phase: "reading", files: i + 1, ofFiles: rels.length, bytes: 0, ofBytes: 0 })
    }
    state.hashed = hashed
    writeState(state, o.stateFile)
    // 2. room for what isn't there yet, asked before a byte moves
    const todo = [...new Map(entries.filter((e) => !sent.has(e.sha256)).map((e) => [e.sha256, e])).values()]
    const need = todo.reduce((n, e) => n + e.size, 0)
    const room = await api<{ used?: number; uploading?: number; allowance?: number }>(o.api, o.token, "GET", "/v1/storage/usage")
    if (room.status === 200 && typeof room.body.allowance === "number") {

      // nothing at all to back up to is said before anything is read out; a backup that runs out of room part way is
      // refused by the storage itself, file by file, which knows what is there already
      if (room.body.allowance <= 0) throw new Error("Your plan keeps nothing in raea's cloud storage, so there is nowhere to back up to. Backups need a plan with storage.")
    }
    // 3. what isn't there yet, a few files at a time
    let doneBytes = 0, doneFiles = 0
    const left = [...todo]
    const worker = async () => {
      for (let e = left.shift(); e; e = left.shift()) {
        try {
          await (o.send ?? store)(o.api, o.token, from.get(e.sha256)!, undefined, { sha: e.sha256 })
        } catch (err) {
          if (/413|over_allowance/.test((err as Error).message)) throw new Error(`Your storage is full: ${gb(doneBytes)} of this backup's ${gb(need)} went up before it ran out of room. What went up is kept, and the backup carries on from there once there is room.`)
          throw err
        }
        sent.add(e.sha256)
        doneBytes += e.size
        if (++doneFiles % 25 === 0) writeState({ ...state, sent: [...sent] }, o.stateFile)
        o.progress?.({ phase: "sending", files: doneFiles, ofFiles: todo.length, bytes: doneBytes, ofBytes: need })
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, worker))
    } finally {
      left.length = 0
      // what did go is remembered, so a backup that stopped carries on from there
      writeState({ ...state, sent: [...sent] }, o.stateFile)
    }
    // 4. the manifest, and the pointer to it
    o.progress?.({ phase: "listing", files: doneFiles, ofFiles: todo.length, bytes: doneBytes, ofBytes: need })
    const manifest: Manifest = { v: 1, made_at: Date.now(), name: o.name ?? os.hostname(), files: entries }
    const mf = path.join(tmp, "manifest.json")
    writeFileSync(mf, JSON.stringify(manifest))
    const msha = await (o.send ?? store)(o.api, o.token, mf)
    const bytes = entries.reduce((n, e) => n + e.size, 0)
    const pointer = await api(o.api, o.token, "POST", "/v1/storage/backups", { sha256: msha, files: entries.length, bytes, name: manifest.name })
    const keep = new Set(entries.map((e) => e.sha256))
    const last: Last = { at: manifest.made_at, manifest: msha, files: entries.length, bytes, sent: doneBytes, listed: pointer.status === 200 }
    writeState({ hashed, sent: [...sent].filter((s) => keep.has(s)), last }, o.stateFile)
    return last
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

export interface Listed {
  device: string
  name: string | null
  manifest: string
  files: number
  bytes: number
  at: number
}
/** the backups raea's API knows of, newest first (none from an API without the route) */
export async function backups(o: { api: string; token: string }): Promise<Listed[]> {
  const r = await api<{ backups?: Listed[] }>(o.api, o.token, "GET", "/v1/storage/backups")
  return r.status === 200 ? (r.body.backups ?? []) : []
}

async function blobUrl(o: { api: string; token: string }, sha: string): Promise<string> {
  const r = await api<{ url?: string }>(o.api, o.token, "GET", `/v1/storage/blobs/${sha}`)
  if (r.status !== 200 || !r.body.url) throw new Error(`raea's storage doesn't have a file this backup names (${sha.slice(0, 12)}…, ${r.status})`)
  return r.body.url
}

/** A backup's files into `into`, a folder with nothing in it; every file checked against its hash as it lands. */
export async function restore(o: { api: string; token: string; manifest: string; into: string; progress?: (p: Progress) => void }): Promise<{ into: string; files: number; bytes: number }> {
  if (existsSync(o.into) && readdirSync(o.into).length) throw new Error(`${o.into} already has things in it: a backup is restored into an empty folder`)
  const m = (await (await fetch(await blobUrl(o, o.manifest), { signal: AbortSignal.timeout(120_000) })).json()) as Manifest
  if (m?.v !== 1 || !Array.isArray(m.files)) throw new Error("that isn't a backup's manifest")
  const root = path.resolve(o.into)
  const ofBytes = m.files.reduce((n, e) => n + e.size, 0)
  let files = 0, bytes = 0
  const left = [...m.files]
  const worker = async () => {
    for (let e = left.shift(); e; e = left.shift()) {
      const to = path.resolve(root, ...e.path.split("/"))
      // a manifest never writes outside the folder, whatever it names
      if (!to.startsWith(root + path.sep) || !/^[0-9a-f]{64}$/.test(e.sha256)) throw new Error(`the backup names a file raea won't write: ${e.path}`)
      mkdirSync(path.dirname(to), { recursive: true })
      const res = await fetch(await blobUrl(o, e.sha256))
      if (!res.ok || !res.body) throw new Error(`${e.path} didn't download (${res.status})`)
      const hash = createHash("sha256")
      await pipeline(Readable.fromWeb(res.body as never), async function* (src) {
        for await (const chunk of src) {
          hash.update(chunk as Buffer)
          yield chunk
        }
      }, createWriteStream(`${to}.part`))
      if (hash.digest("hex") !== e.sha256) {
        rmSync(`${to}.part`, { force: true })
        throw new Error(`${e.path} came back different from what was backed up`)
      }
      renameSync(`${to}.part`, to)
      bytes += e.size
      files++
      o.progress?.({ phase: "fetching", files, ofFiles: m.files.length, bytes, ofBytes })
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, worker))
  } catch (e) {
    left.length = 0
    throw e
  }
  return { into: root, files, bytes }
}

/** A restored folder made the work folder (called as the host starts, before the local cloud opens, after home.ts's
 *  own move). What was the work folder is kept beside it, named for the moment, and never deleted here. */
export function restoreIfAsked(log: (line: string) => void = () => {}, env: Record<string, string | undefined> = process.env, now = Date.now()): void {
  const from = readPrefs().workRestoreNext
  if (typeof from !== "string" || !from || env.RAEA_LOCAL_CLOUD) return
  writePref("workRestoreNext", undefined)
  const home = workHome(env)
  if (!existsSync(from) || !readdirSync(from).length) return log(`the restored backup at ${from} is gone: the work folder stays as it is`)
  try {
    let kept: string | undefined
    if (existsSync(home)) {
      kept = `${home}.before-restore-${now}`
      renameSync(home, kept)
    }
    mkdirSync(path.dirname(home), { recursive: true })
    try {
      renameSync(from, home)
    } catch (e) {
      if (kept) renameSync(kept, home) // put back: nothing changed
      throw e
    }
    writePref("workRestoreWas", kept)
    log(`the work folder is now the restored backup${kept ? ` (what was there is kept at ${kept})` : ""}`)
  } catch (e) {
    log(`the restored backup wasn't put in place: ${(e as Error).message}`)
  }
}
