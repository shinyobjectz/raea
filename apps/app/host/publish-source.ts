import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { createWriteStream } from "node:fs"
import { API } from "./auth.ts"
import { MEDIA } from "./paths.ts"

// Where a post's video can come from (raea docs/publish.md, the calendar): a feed render (a media path), a file in one
// of this machine's libraries (its absolute path), or a file picked from Google Drive (a Drive connection and the
// file's id, read through raea-api). A source is turned into a local file before it's kept in storage, and the page
// previews any of them through GET /host/publish/media. Drive picks are remembered on this machine, so they wait in
// the calendar's Ready list until they're scheduled.

type Token = () => Promise<string | null>
export interface Source {
  path?: string
  local?: string
  drive?: { connection: string; file: string }
}
export interface DrivePick { connection: string; id: string; name: string; mimeType: string; size: number | null; at: number }

const VIDEO = /\.(mp4|m4v|mov|webm)$/i
const PICKS = () => process.env.RAEA_DRIVE_PICKS ?? path.join(homedir(), ".raea/publish/drive.json")
const ID = /^[\w-]+$/

/** The file a feed media path names, under the media folder only. */
function feedFile(media: string): string {
  const rel = path.normalize(media.replace(/^\/?media\//, "")).replace(/^([/\\]|\.\.[/\\])+/, "")
  const f = path.join(MEDIA, rel)
  if (!f.startsWith(MEDIA) || !existsSync(f) || !statSync(f).isFile()) throw new Error(`There's no render at ${media} on this machine.`)
  return f
}

/** A library's file on this machine: a video, by its absolute path. */
function localFile(abs: string): string {
  const f = path.resolve(abs)
  if (!VIDEO.test(f) || !existsSync(f) || !statSync(f).isFile()) throw new Error(`There's no video at ${abs} on this machine.`)
  return f
}

const driveUrl = (d: { connection: string; file: string }) => {
  if (!ID.test(d.connection) || !ID.test(d.file)) throw new Error("Which Drive file? An id is needed.")
  return `${API()}/v1/connections/${d.connection}/drive/files/${d.file}`
}

/** The source as a file on this machine; `done` removes it when it was fetched only for this. */
export async function resolve(s: Source, token: Token): Promise<{ file: string; done: () => Promise<void> }> {
  if (s.path) return { file: feedFile(s.path), done: async () => {} }
  if (s.local) return { file: localFile(s.local), done: async () => {} }
  if (s.drive) {
    const t = await token()
    if (!t) throw new Error("Sign in to raea first (Settings → Account).")
    const r = await fetch(driveUrl(s.drive), { headers: { authorization: `Bearer ${t}` } }).catch(() => null)
    if (!r?.ok || !r.body) throw new Error(`Couldn't read that file from Google Drive${r ? ` (${r.status})` : ""}.`)
    const file = path.join(tmpdir(), `raea-drive-${s.drive.file}-${Date.now()}`)
    await pipeline(Readable.fromWeb(r.body as never), createWriteStream(file))
    return { file, done: () => rm(file, { force: true }) }
  }
  throw new Error("Pick a video to publish.")
}

/** Drive picks kept on this machine, newest first. */
export function picks(): DrivePick[] {
  try {
    return JSON.parse(readFileSync(PICKS(), "utf8")) as DrivePick[]
  } catch {
    return []
  }
}
export function keepPicks(connection: string, files: Omit<DrivePick, "connection" | "at">[]) {
  const now = Date.now()
  const fresh = files.filter((f) => ID.test(f.id)).map((f) => ({ ...f, connection, at: now }))
  const all = [...fresh, ...picks().filter((p) => !fresh.some((f) => f.id === p.id))].slice(0, 500)
  mkdirSync(path.dirname(PICKS()), { recursive: true })
  writeFileSync(PICKS(), JSON.stringify(all, null, 1), { mode: 0o600 })
  return all
}
export function dropPick(id: string) {
  const all = picks().filter((p) => p.id !== id)
  writeFileSync(PICKS(), JSON.stringify(all, null, 1), { mode: 0o600 })
  return all
}

/** GET /host/publish/media?local=ABS | ?drive=CONN&file=ID: a library or Drive video to preview, ranges honoured. */
export async function serveMedia(req: IncomingMessage, res: ServerResponse, token: Token) {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  try {
    if (q.get("local")) {
      const f = localFile(q.get("local")!)
      const size = statSync(f).size
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "")
      const type = f.endsWith(".webm") ? "video/webm" : f.endsWith(".mov") ? "video/quicktime" : "video/mp4"
      if (!m) {
        res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes" })
        return void createReadStream(f).pipe(res)
      }
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      res.writeHead(206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes" })
      return void createReadStream(f, { start, end }).pipe(res)
    }
    const t = await token()
    if (!t) throw new Error("signed out")
    const r = await fetch(driveUrl({ connection: q.get("drive") ?? "", file: q.get("file") ?? "" }), {
      headers: { authorization: `Bearer ${t}`, ...(req.headers.range ? { range: req.headers.range } : {}) },
    })
    const h: Record<string, string> = {}
    for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) if (r.headers.get(k)) h[k] = r.headers.get(k)!
    res.writeHead(r.status, h)
    if (r.body) await pipeline(Readable.fromWeb(r.body as never), res)
    else res.end()
  } catch (e) {
    if (!res.headersSent) res.writeHead(404, { "content-type": "text/plain" })
    res.end((e as Error).message)
  }
}
