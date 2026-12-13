// Google Drive in the Index (raea docs/index.feature IX8; Shane 11-14: "a plugin that is able to do this for google
// drive"): files picked in Google's Picker go in from Drive's own thumbnails, the originals never downloaded. Drive's
// drive.file scope lets raea read only the files a person picks (raea-api src/connect/pick.ts), and raea-api hands this
// computer that connection's token for them (GET /v1/connections/ID/token, as it does the Picker's page). Each picked
// picture's or video's thumbnail is kept in a folder beside the index, one folder per connection, which the indexer reads
// as any folder source; a map there (drive.json) names each file and says where it opens, its page in Google Drive.
// raea's servers see the asks, never a picture.
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Client } from "./api.ts"

export interface Picked { id: string; name: string; mimeType: string; size?: number | null }
interface Kept { name: string; mimeType: string; modified?: string }
type Names = Record<string, Kept>
export interface Pulled { folder: string; added: number; kept: number; skipped: { name: string; why: string }[] }
type Fetch = typeof fetch
type Sips = (from: string, to: string) => Promise<void>

const ID = /^[\w-]+$/
const MAP = "drive.json"
const EXTS = ["jpg", "png", "webp"]
/** how many files are asked of Drive at once */
const AT_ONCE = 8
/** a thumbnail's longest side: the indexer embeds at 256 px and keeps its own 256 px thumbnails */
const SIDE = 512
/** an original fetched only to make a picture's thumbnail when Drive has none, no bigger than this */
const MAX_ORIGINAL = 200 * 1024 * 1024
/** the walker leaves out files under 1 KB (raea systems/index walk.rs) */
const MIN_BYTES = 1024

/** Drive's API: RAEA_GOOGLE_APIS (a fake Google in tests), else Google's. */
export const googleApis = () => (process.env.RAEA_GOOGLE_APIS ?? "https://www.googleapis.com").replace(/\/$/, "")
export const drivePage = (id: string) => `https://drive.google.com/file/d/${id}/view`

/** Where picked files' thumbnails are kept: beside the index's own folder, one folder per Drive connection. */
export const driveHome = (indexHome: string) => path.join(path.dirname(indexHome), "drive")
/** driveHome as the indexer names it (it resolves links in a folder's path), when it's there */
export function driveHomeReal(indexHome: string): string {
  try {
    return realpathSync(driveHome(indexHome))
  } catch {
    return driveHome(indexHome)
  }
}
export function driveFolder(indexHome: string, connection: string): string {
  if (!ID.test(connection)) throw new Error("Which Google Drive? A connection id is needed.")
  return path.join(driveHome(indexHome), connection)
}

/** The connection and Drive file id of a thumbnail kept for the Index, or null for any other file. */
export function driveFileOf(indexHome: string, locator: string): { connection: string; id: string; folder: string } | null {
  for (const home of new Set([driveHome(indexHome), driveHomeReal(indexHome)])) {
    const rel = path.relative(home, locator)
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue
    const parts = rel.split(path.sep)
    const id = parts.length === 2 ? path.parse(parts[1]).name : ""
    if (ID.test(parts[0]) && ID.test(id)) return { connection: parts[0], id, folder: path.join(home, parts[0]) }
  }
  return null
}

/** Whether a source's root is one of the Drive folders (the page shows it as Google Drive, and removing it drops the
 *  thumbnails, which are raea's own and kept only for the index). */
export function isDriveFolder(indexHome: string, root: string): boolean {
  return [driveHome(indexHome), driveHomeReal(indexHome)].some((h) => path.dirname(root) === h && ID.test(path.basename(root)))
}
export function dropDriveFolder(indexHome: string, root: string) {
  if (isDriveFolder(indexHome, root)) rmSync(root, { recursive: true, force: true })
}

const cache = new Map<string, { at: number; names: Names }>()
function readNames(folder: string): Names {
  try {
    const at = statSync(path.join(folder, MAP)).mtimeMs
    const c = cache.get(folder)
    if (c?.at === at) return c.names
    const names = JSON.parse(readFileSync(path.join(folder, MAP), "utf8")) as Names
    cache.set(folder, { at, names })
    return names
  } catch {
    return {}
  }
}

/** A hit on a picked file's thumbnail, named as the file is in Drive and with its page there (`web`). */
export function dressHit<H extends { locator: string; name: string }>(indexHome: string, h: H): H & { web?: string } {
  const f = driveFileOf(indexHome, h.locator)
  if (!f) return h
  return { ...h, name: readNames(f.folder)[f.id]?.name ?? h.name, web: drivePage(f.id) }
}

const sips: Sips = (from, to) => new Promise((ok, no) => execFile("/usr/bin/sips", ["-s", "format", "jpeg", "-Z", String(SIDE), from, "--out", to], (e) => (e ? no(e) : ok())))

/** Drive's thumbnail links are on Google's own hosts (or the fake Google's in tests): the token goes nowhere else. */
function trusted(link: string): boolean {
  try {
    const u = new URL(link)
    return u.protocol === "https:" ? /(^|\.)(googleusercontent|google)\.com$/.test(u.hostname) : u.host === new URL(googleApis()).host
  } catch {
    return false
  }
}

/** Writes bytes beside their place under a hidden name (the walker skips those), then moves them in: the indexer never
 *  reads half a picture. */
function writeWhole(to: string, bytes: Buffer) {
  const tmp = path.join(path.dirname(to), `.${path.basename(to)}.part`)
  writeFileSync(tmp, bytes)
  renameSync(tmp, to)
}

/** The picked files' thumbnails into the connection's folder: Drive's thumbnail of each picture and video (one already
 *  kept for the same version is kept), or for a picture Drive has none of, the original made small here and let go.
 *  Anything else picked (a document, a sound) is left out and said. */
export async function pullPicked(cloud: Pick<Client, "call">, indexHome: string, connection: string, files: Picked[], o: { fetch?: Fetch; sips?: Sips; platform?: NodeJS.Platform } = {}): Promise<Pulled> {
  const get = o.fetch ?? fetch
  const folder = driveFolder(indexHome, connection)
  mkdirSync(folder, { recursive: true })
  const { access_token } = await cloud.call<{ access_token: string }>("GET", `/v1/connections/${connection}/token`)
  const auth = { authorization: `Bearer ${access_token}` }
  const names = { ...readNames(folder) }
  const out: Pulled = { folder, added: 0, kept: 0, skipped: [] }
  const at = (id: string, ext: string) => path.join(folder, `${id}.${ext}`)

  const one = async (f: Picked) => {
    if (!ID.test(f.id)) return void out.skipped.push({ name: f.name, why: "not a Google Drive file" })
    const meta = await get(`${googleApis()}/drive/v3/files/${f.id}?fields=id,name,mimeType,thumbnailLink,modifiedTime&supportsAllDrives=true`, { headers: auth, signal: AbortSignal.timeout(30_000) })
    if (!meta.ok) return void out.skipped.push({ name: f.name, why: meta.status === 404 ? "Google Drive won't let raea read it: pick it again" : `Google Drive answered ${meta.status}` })
    const m = (await meta.json()) as { name?: string; mimeType?: string; thumbnailLink?: string; modifiedTime?: string }
    const kept: Kept = { name: m.name ?? f.name, mimeType: m.mimeType ?? f.mimeType, modified: m.modifiedTime }
    const video = kept.mimeType.startsWith("video/")
    // drive.file reaches what was picked, not what's in a picked folder
    if (kept.mimeType === "application/vnd.google-apps.folder") return void out.skipped.push({ name: kept.name, why: "a folder: open it in the Picker and pick what's in it" })
    if (!video && !kept.mimeType.startsWith("image/")) return void out.skipped.push({ name: kept.name, why: "not a picture or a video" })
    if (EXTS.some((e) => existsSync(at(f.id, e))) && names[f.id]?.modified && names[f.id].modified === kept.modified) {
      names[f.id] = kept
      return void out.kept++
    }
    let wrote: string | null = null
    // why Drive's thumbnail didn't come, when it has one: said as it is, so a refusal isn't read as "not made yet"
    let refused: string | null = null
    if (m.thumbnailLink && trusted(m.thumbnailLink)) {
      const r = await get(m.thumbnailLink.replace(/=s\d+$/, `=s${SIDE}`), { headers: auth, signal: AbortSignal.timeout(30_000) }).catch(() => null)
      const type = r?.headers.get("content-type") ?? ""
      const ext = /png/.test(type) ? "png" : /webp/.test(type) ? "webp" : /jpe?g/.test(type) ? "jpg" : null
      if (r?.ok && ext) {
        const bytes = Buffer.from(await r.arrayBuffer())
        if (bytes.length < MIN_BYTES) return void out.skipped.push({ name: kept.name, why: "too small a picture to search" })
        writeWhole((wrote = at(f.id, ext)), bytes)
      } else refused = r ? `${r.status}${r.ok ? ` ${type || "no type"}` : ""}` : "no answer"
    }
    if (!wrote && !video && (o.platform ?? process.platform) === "darwin") {
      // Drive has no thumbnail of it (yet): the original, made small here, then let go
      const r = await get(`${googleApis()}/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`, { headers: auth, signal: AbortSignal.timeout(120_000) })
      if (r.ok && Number(r.headers.get("content-length") ?? 0) <= MAX_ORIGINAL) {
        const tmp = path.join(folder, `.${f.id}.original`), small = path.join(folder, `.${f.id}.small.jpg`)
        try {
          writeFileSync(tmp, Buffer.from(await r.arrayBuffer()))
          await (o.sips ?? sips)(tmp, small)
          renameSync(small, (wrote = at(f.id, "jpg")))
        } finally {
          rmSync(tmp, { force: true })
          rmSync(small, { force: true })
        }
      } else await r.body?.cancel()
    }
    if (!wrote) return void out.skipped.push({ name: kept.name, why: refused ? `Google Drive's picture of it didn't come (${refused})` : video ? "Google Drive hasn't made a picture of this video yet" : "Google Drive has no picture of it" })
    // one thumbnail a file: an older one in another format goes
    for (const e of EXTS) if (at(f.id, e) !== wrote) rmSync(at(f.id, e), { force: true })
    names[f.id] = kept
    out.added++
  }

  const queue = files.slice()
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const file = f
        await one(file).catch((e: Error) => out.skipped.push({ name: file.name, why: e.message }))
      }
    }),
  )
  writeWhole(path.join(folder, MAP), Buffer.from(JSON.stringify(names)))
  return out
}
