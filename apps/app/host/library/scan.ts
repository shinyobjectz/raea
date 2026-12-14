import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { readdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { sha256 } from "./api.ts"
import type { Kind } from "./index-file.ts"

// Finding a source's files on this machine (raea-platform docs/libraries.feature, "Making libraries", "Watching for changes"): a
// folder is read where it is; an external drive is known by its volume UUID, so a source on it comes online on
// whichever Mac it's plugged into, at whatever /Volumes name. Hashes are kept per source and path with the size and
// mtime they were made from, so a rescan hashes only what changed.

export const KINDS: Record<string, Kind> = Object.fromEntries([
  ...["mp4", "mov", "m4v", "mkv", "webm", "avi", "mxf", "mts", "m2ts", "3gp"].map((e) => [e, "video"]),
  ...["jpg", "jpeg", "png", "webp", "heic", "heif", "tif", "tiff", "gif", "bmp", "avif"].map((e) => [e, "image"]),
  ...["wav", "mp3", "m4a", "aac", "flac", "aif", "aiff", "ogg", "opus", "caf"].map((e) => [e, "audio"]),
]) as Record<string, Kind>

export const kindOf = (file: string): Kind | undefined => KINDS[path.extname(file).slice(1).toLowerCase()]

const SKIP = new Set(["node_modules", ".git", "target", "Library", ".Trash", ".Spotlight-V100", ".fseventsd", ".TemporaryItems"])

/** Media files under `root`, relative paths, skipping hidden folders, app bundles and build folders. */
export async function walk(root: string, max = 200_000): Promise<string[]> {
  const out: string[] = []
  async function go(dir: string) {
    if (out.length >= max) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory() && !/\.(app|photoslibrary|fcpbundle|bundle)$/i.test(e.name)) await go(p)
      else if (e.isFile() && kindOf(e.name)) out.push(path.relative(root, p))
    }
  }
  await go(root)
  return out
}

/** How much a folder holds, counted for at most `ms` (or `max` files): enough to say whether reading it is quick.
 *  done is false when the count stopped early (there's more). */
export async function measure(root: string, o: { ms?: number; max?: number } = {}): Promise<{ files: number; bytes: number; done: boolean }> {
  const until = Date.now() + (o.ms ?? 800)
  const max = o.max ?? 5000
  let files = 0, bytes = 0, done = true
  async function go(dir: string) {
    if (!done) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (files >= max || Date.now() > until) return void (done = false)
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory() && !/\.(app|photoslibrary|fcpbundle|bundle)$/i.test(e.name)) await go(p)
      else if (e.isFile() && kindOf(e.name)) (files++, (bytes += statSync(p, { throwIfNoEntry: false })?.size ?? 0))
    }
  }
  await go(root)
  return { files, bytes, done }
}

// ---- volumes ----

const sh = (cmd: string, args: string[]) => new Promise<string>((ok) => execFile(cmd, args, { maxBuffer: 1 << 20 }, (e, o) => ok(e ? "" : o)))

export interface Volume { uuid: string; mount: string; name: string; /** photos in DCIM: a camera, a card or a phone that mounts as a drive */ camera?: boolean }

/** Mounted volumes other than the boot disk, by UUID (diskutil). */
export async function volumes(): Promise<Volume[]> {
  const boot = realpathSync("/")
  const names = await readdir("/Volumes").catch(() => [] as string[])
  const out: Volume[] = []
  for (const name of names) {
    const mount = path.join("/Volumes", name)
    if (realpathSync(mount) === boot) continue
    const plist = await sh("diskutil", ["info", "-plist", mount])
    const uuid = /<key>VolumeUUID<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1]
    if (uuid) out.push({ uuid, mount, name, ...(existsSync(path.join(mount, "DCIM")) ? { camera: true } : {}) })
  }
  return out
}

/** Where an absolute path lives: on an external volume (its UUID and the path inside it) or on this computer. */
export async function placeOf(abs: string): Promise<{ kind: "volume"; volume: Volume; inner: string } | { kind: "folder" }> {
  const m = /^\/Volumes\/([^/]+)(\/.*)?$/.exec(abs)
  if (m) {
    const v = (await volumes()).find((x) => x.name === m[1])
    if (v) return { kind: "volume", volume: v, inner: m[2] ?? "/" }
  }
  return { kind: "folder" }
}

// ---- hashes kept between scans ----

const STATE = () => process.env.RAEA_LIBRARY_STATE ?? path.join(os.homedir(), ".raea/library/hashes.json")
type Seen = Record<string, Record<string, { size: number; mtime: number; sha: string }>>
let seen: Seen | undefined
const load = (): Seen => (seen ??= existsSync(STATE()) ? JSON.parse(readFileSync(STATE(), "utf8")) : {})
export function save() {
  mkdirSync(path.dirname(STATE()), { recursive: true })
  writeFileSync(STATE(), JSON.stringify(load()))
}

export interface Found { path: string; sha256: string; size: number; mtime: number; kind: Kind }

/** A scan of one source's folder: every media file with its hash (made again only when size or mtime changed), and
 *  the paths that were there last time and aren't now. */
export async function scan(sourceId: string, root: string, onFile?: (n: number, total: number) => void): Promise<{ found: Found[]; gone: string[] }> {
  const was = (load()[sourceId] ??= {})
  const rels = await walk(root)
  const found: Found[] = []
  for (const [n, rel] of rels.entries()) {
    const abs = path.join(root, rel)
    let st
    try {
      st = statSync(abs)
    } catch {
      continue
    }
    const k = was[rel]
    const sha = k && k.size === st.size && k.mtime === Math.floor(st.mtimeMs) ? k.sha : await sha256(abs).catch(() => null)
    if (!sha) continue
    was[rel] = { size: st.size, mtime: Math.floor(st.mtimeMs), sha }
    found.push({ path: rel, sha256: sha, size: st.size, mtime: Math.floor(st.mtimeMs), kind: kindOf(rel)! })
    onFile?.(n + 1, rels.length)
    if (n % 200 === 199) save()
  }
  const now = new Set(rels)
  const gone = Object.keys(was).filter((p) => !now.has(p))
  for (const p of gone) delete was[p]
  save()
  return { found, gone }
}

export function forget(sourceId: string) {
  delete load()[sourceId]
  save()
}
