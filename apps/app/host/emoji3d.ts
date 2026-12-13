// raea's 3D emoji (src/ui/Emoji3d.tsx): the sprite atlases the emoji pipeline publishes (shinyobjectz/Splatoto, the
// 3D emoji session) at media.raea.io/emoji3d/v1/, fetched the first time a mark wears one and kept on this computer, so a
// mark draws offline after that and the page never loads anything from outside itself. /host/emoji3d/<file> answers:
//   index.json              which emoji there are (read from the network again at most hourly; the copy kept when offline)
//   <code>.webp             an emoji's 9 x 5 atlas (turn -45..45 across, tilt 25..-25 down, 128 px cells)
//   <code>_parts.webp       its parts map in the same cells (body, features, whites: host/emoji-tint.ts)
//   tint/a<N>/<code>.webp   the same tinted to the app's hue N (pre-rendered by the pipeline)
//   tint/x<rrggbb>/<code>.webp  the same tinted to any colour, made here from the atlas and its parts map (Shane 11-15:
//                           "make sure tint is a full picker not just tint by this color")
//   still/index.json        the picker's library: every Noto emoji (4,007) with its character, name, group, Unicode
//                           order and CLDR keywords
//   still/<code>.webp       Noto's own 3D picture of it, 72 px (googlefonts/noto-emoji 3D/png/72, OFL 1.1): what the
//                           picker shows, one small still a cell instead of an atlas (Shane 11-15: "the static emoji
//                           library for noto not loading and previewing every sprite sheet")
// and /host/emoji3d/search?q=WORDS the picker's search by meaning: the stills indexed with SigLIP 2 in an index of
// their own (raea index serve --home <cache>/search, never the person's Index), on a Mac.
// A picture is kept for good: v1 in the address changes when the pictures do. One that isn't there is asked again
// after an hour, not on every mark drawn. The stills come as one tar (still/pack.tar), unpacked here once.
import { execFile } from "node:child_process"
import { existsSync, readdirSync, realpathSync } from "node:fs"
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { hexLab, tint, type Lab } from "./emoji-tint.ts"
import { FastIndex, serveCommand } from "./library/fast.ts"

const BASE = () => process.env.RAEA_EMOJI3D_BASE ?? "https://media.raea.io/emoji3d/v1/"
const DIR = () => process.env.RAEA_EMOJI3D_CACHE ?? path.join(homedir(), ".raea", "cache", "emoji3d", "v1")
const CODE = "[0-9a-f]{2,6}(?:_[0-9a-f]{2,6})*"
/** what may be asked: the indexes, an atlas, its parts map, a tinted one, a still; nothing else reaches the network or the disk */
export const SAFE = new RegExp(`^(?:index\\.json|still/index\\.json|still/${CODE}\\.webp|(?:tint/(?:a[0-7]|x[0-9a-f]{6})/)?${CODE}(?:_parts)?\\.webp)$`)
const HOUR = 3_600_000

const asking = new Map<string, Promise<Buffer | null>>()
const absent = new Map<string, number>()

async function keep(file: string, bytes: Buffer) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.part`
  await writeFile(tmp, bytes)
  await rename(tmp, file)
}

async function fetched(rel: string): Promise<Buffer | null> {
  const seen = absent.get(rel)
  if (seen && Date.now() - seen < HOUR) return null
  const r = await fetch(new URL(rel, BASE()), { signal: AbortSignal.timeout(rel.endsWith(".tar") ? 120_000 : 15_000) })
  if (r.status === 404 || r.status === 403) {
    absent.set(rel, Date.now())
    return null
  }
  if (!r.ok) throw new Error(`media.raea.io answered ${r.status} for ${rel}`)
  const bytes = Buffer.from(await r.arrayBuffer())
  absent.delete(rel)
  await keep(path.join(DIR(), rel), bytes)
  return bytes
}

/** once at a time per file */
function once(rel: string, make: () => Promise<Buffer | null>): Promise<Buffer | null> {
  let p = asking.get(rel)
  if (!p) {
    p = make().finally(() => asking.delete(rel))
    asking.set(rel, p)
  }
  return p
}

/** The file, from this computer when it's kept (an index while it's under an hour old), else from media.raea.io (a custom
 *  tint made here, a still unpacked from the pack); the copy kept when the network can't be had. */
export async function emoji3d(rel: string): Promise<Buffer | null> {
  if (!SAFE.test(rel)) throw Object.assign(new Error(`${rel} isn't a 3D emoji file`), { status: 400 })
  const file = path.join(DIR(), rel)
  const kept = await stat(file).catch(() => null)
  if (kept && (!rel.endsWith("index.json") || Date.now() - kept.mtimeMs < HOUR)) return readFile(file)
  const custom = /^tint\/x([0-9a-f]{6})\/(.+)\.webp$/.exec(rel)
  if (custom) return once(rel, () => tinted(custom[1], custom[2]))
  if (rel.startsWith("still/") && rel !== "still/index.json") return (await stills()) ? readFile(file).catch(() => null) : null
  return once(rel, () => fetched(rel)).catch((e: Error) => (kept ? readFile(file) : Promise.reject(e)))
}

// ---- the picker's stills: one tar from media.raea.io, unpacked into <cache>/still once

let unpacking: Promise<boolean> | null = null
const DONE = ".unpacked"
const run = (cmd: string, args: string[]) => new Promise<void>((ok, no) => execFile(cmd, args, { timeout: 120_000 }, (e) => (e ? no(e) : ok())))

/** Whether the stills are on this computer: the pack fetched and unpacked the first time they're asked. */
export function stills(): Promise<boolean> {
  const dir = path.join(DIR(), "still")
  if (existsSync(path.join(dir, DONE))) return Promise.resolve(true)
  unpacking ??= (async () => {
    const pack = path.join(DIR(), "still", "pack.tar")
    if (!existsSync(pack) && !(await fetched("still/pack.tar"))) return false
    // tar is on every Mac and Linux, and on Windows 10 and later
    await run("tar", ["-xf", pack, "-C", dir])
    await rm(pack, { force: true })
    await writeFile(path.join(dir, DONE), "")
    return true
  })()
    .catch(() => false)
    .finally(() => (unpacking = null))
  return unpacking
}

// ---- a 3D emoji tinted to any colour: the atlas and its parts map decoded with sharp (raea.app carries it for
// @huggingface/transformers: tools/raea-app/natives.sh), tinted (emoji-tint.ts), kept as tint/x<rrggbb>/<code>.webp

type Sharp = (input: Buffer | Uint8Array, o?: { raw: { width: number; height: number; channels: 4 } }) => {
  ensureAlpha(): ReturnType<Sharp>
  resize(w: number, h: number, o?: { fit: "fill" }): ReturnType<Sharp>
  raw(): ReturnType<Sharp>
  webp(o: { quality: number; alphaQuality: number }): ReturnType<Sharp>
  toBuffer(o: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }>
  toBuffer(): Promise<Buffer>
}
let sharpOf: Sharp | null | undefined
/** sharp beside the host (raea.app's feed/node_modules), else beside transformers (a pnpm install), else none */
export function loadSharp(): Sharp | null {
  if (sharpOf !== undefined) return sharpOf
  const here = createRequire(import.meta.url)
  const from = [here]
  for (const d of (here("node:module") as { _nodeModulePaths(p: string): string[] })._nodeModulePaths(path.dirname(fileURLToPath(import.meta.url)))) {
    const t = path.join(d, "@huggingface", "transformers", "package.json")
    if (existsSync(t)) {
      from.push(createRequire(realpathSync(t)))
      break
    }
  }
  sharpOf = null
  for (const r of from) {
    try {
      const m = r("sharp") as Sharp | { default: Sharp }
      sharpOf = typeof m === "function" ? m : m.default
      break
    } catch {
      // not here
    }
  }
  return sharpOf
}

/** the body's mean colour the library's index measured (body_lab), when it has it */
async function bodyOf(code: string): Promise<Lab | undefined> {
  const idx = await emoji3d("index.json").catch(() => null)
  if (!idx) return undefined
  try {
    const j = JSON.parse(idx.toString()) as { emoji?: Record<string, { body_lab?: unknown }> }
    const b = j.emoji?.[code]?.body_lab
    return Array.isArray(b) && b.length === 3 && b.every((v) => typeof v === "number") ? (b as Lab) : undefined
  } catch {
    return undefined
  }
}

async function tinted(hex: string, code: string): Promise<Buffer | null> {
  const sharp = loadSharp()
  if (!sharp) return null
  const [atlas, parts] = await Promise.all([emoji3d(`${code}.webp`), emoji3d(`${code}_parts.webp`)])
  if (!atlas || !parts) return null
  const a = await sharp(atlas).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const p = await sharp(parts).ensureAlpha().resize(a.info.width, a.info.height, { fit: "fill" }).raw().toBuffer()
  const px = tint(new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength), new Uint8Array(p.buffer, p.byteOffset, p.byteLength), hexLab(hex), await bodyOf(code))
  const out = await sharp(px, { raw: { width: a.info.width, height: a.info.height, channels: 4 } })
    .webp({ quality: 86, alphaQuality: 90 })
    .toBuffer()
  await keep(path.join(DIR(), "tint", `x${hex}`, `${code}.webp`), out)
  return out
}

// ---- search by meaning: the stills in an index of their own, searched by SigLIP 2's text tower (a Mac only: the
// Index's fast pass runs on a Mac). Stopped after a few idle minutes, so it doesn't hold its model.

const SEARCH_HOME = () => path.join(DIR(), "search")
const IDLE = 5 * 60_000
let searcher: FastIndex | null = null
let idle: NodeJS.Timeout | undefined
let added: Promise<boolean> | null = null

function searchIndex(): FastIndex {
  searcher ??= new FastIndex(() => {
    const { cmd, args } = serveCommand()
    return { cmd, args: [...args, "--home", SEARCH_HOME()] }
  })
  clearTimeout(idle)
  idle = setTimeout(() => searcher?.stop(), IDLE)
  idle.unref?.()
  return searcher
}

/** the stills folder is a source of the emoji index (added once; the serve lists it again on each start, cheaply) */
function indexed(ix: FastIndex): Promise<boolean> {
  added ??= (async () => {
    if (!(await stills())) return false
    const dir = path.join(DIR(), "still")
    const { sources } = (await ix.ask({ op: "status" })) as { sources?: { root: string }[] }
    if (!sources?.some((s) => path.resolve(s.root) === path.resolve(dir))) await ix.ask({ op: "add", path: dir })
    return true
  })().catch(() => ((added = null), false))
  return added
}

/** Emoji codes for the words by meaning, best first, or none (not a Mac, the stills or the indexer not there). */
export async function searchEmoji(q: string, k = 48): Promise<string[]> {
  if (process.platform !== "darwin" || process.env.RAEA_EMOJI3D_SEARCH === "0") return []
  const ix = searchIndex()
  if (!(await indexed(ix))) return []
  if (!q.trim()) {
    void ix.ask({ op: "warm" }).catch(() => {})
    return []
  }
  const { hits } = (await ix.ask({ op: "search", q, k })) as { hits?: { name?: string }[] }
  return (hits ?? []).flatMap((h) => {
    const m = /^([0-9a-f_]+)\.webp$/.exec(h.name ?? "")
    return m ? [m[1]] : []
  })
}

/** how many stills are unpacked (the e2e host's check that the pack went in) */
export const stillCount = () => {
  try {
    return readdirSync(path.join(DIR(), "still")).filter((f) => f.endsWith(".webp")).length
  } catch {
    return 0
  }
}

export async function emoji3dFile(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rel = decodeURIComponent(new URL(req.url ?? "/", "http://host").pathname.replace(/^\/host\/emoji3d\/?/, ""))
  if (rel === "search") {
    const q = (new URL(req.url ?? "/", "http://host").searchParams.get("q") ?? "").slice(0, 200)
    const codes = await searchEmoji(q).catch(() => [])
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify({ codes }))
    return
  }
  if (!SAFE.test(rel)) {
    res.statusCode = 400
    res.end(`${rel} isn't a 3D emoji file`)
    return
  }
  const bytes = await emoji3d(rel).catch(() => null)
  if (!bytes) {
    res.statusCode = 404
    res.end()
    return
  }
  const json = rel.endsWith(".json")
  res.setHeader("content-type", json ? "application/json" : "image/webp")
  res.setHeader("cache-control", json ? "no-cache" : "public, max-age=31536000, immutable")
  res.end(bytes)
}
