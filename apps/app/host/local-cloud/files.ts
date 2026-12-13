// A local workspace's file links (/f/<bot>/<file id>?exp&sig, the links raea cloud signs) answered from the disk they
// are on. The Worker's own answer is right on Cloudflare, where R2 streams; run here (run.ts) its answer was read whole
// into this host's memory before a byte went to the page, a 1.2 GB delivery for every <video> that asked for its
// first frame, and the page was handed nothing smaller than the original: the inbox of one real workspace put up 43
// videos and 81 full-size pictures and the app passed 10 GB in 14 seconds (11-25, Shane: "thumbnails and inbox load
// times and other page load times can be really long").
// Here: the Worker still checks the link (a HEAD: its signature and expiry are the gate, as before), then the file
// goes from disk in ranges. Two small copies are asked for by the page (raea cloud's dashboard, when it runs on this
// computer: board-simple/feedcard.js small()):
//   ?thumb=1   a picture 480 px wide (of a picture, or a frame near a video's start), made once (preview/proxies.ts)
//   ?light=1   a video's light copy (540 lines), what the page scrubs and plays in a card
// A copy that can't be made (no room, a kind raea can't read) answers with the original, as before.
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, createReadStream } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { ensure } from "../preview/proxies.ts"

const LINK = /^\/f\/([a-z0-9_-]{1,80})\/(file-[0-9a-f]{24})(?:\?(.*))?$/
const EXT: Record<string, string> = {
  "video/mp4": ".mp4", "video/quicktime": ".mov", "video/webm": ".webm", "video/x-m4v": ".m4v",
  "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif",
}
/** a picture this small is its own thumbnail */
const SMALL_PICTURE = 200 * 1024
/** a video this small is its own light copy */
const SMALL_VIDEO = 8 * 1024 * 1024

export interface Asked {
  bot: string
  id: string
  /** the link without what this host adds to it: what the Worker signed */
  signed: string
  want: "thumb" | "light" | null
}
/** a file link's parts, or null for any other address */
export function asked(url: string): Asked | null {
  const m = LINK.exec(url)
  if (!m) return null
  const q = new URLSearchParams(m[3] ?? "")
  const want = q.get("thumb") ? "thumb" : q.get("light") ? "light" : null
  q.delete("thumb")
  q.delete("light")
  const rest = q.toString()
  return { bot: m[1], id: m[2], signed: `/f/${m[1]}/${m[2]}${rest ? `?${rest}` : ""}`, want }
}

export interface Found {
  /** where its bytes are: a file moved from v2 names its original (migrate.ts), used while it's unchanged, so v2's
   *  copies of it (keyed by its path) are found again */
  file: string
  type: string
  size: number
}
/** the file a link names, in the local cloud's bucket under `dir`; null when it isn't there */
export function found(dir: string, a: Pick<Asked, "bot" | "id">): Found | null {
  const f = path.join(dir, "files", "bots", a.bot, a.id)
  if (!existsSync(f)) return null
  let meta: { size?: number; httpMetadata?: { contentType?: string }; customMetadata?: { source?: string } } = {}
  try {
    meta = JSON.parse(readFileSync(`${f}.r2meta.json`, "utf8"))
  } catch {
    // no metadata: the file as it is
  }
  const size = statSync(f).size
  const from = meta.customMetadata?.source
  const file = from && existsSync(from) && statSync(from).size === size ? from : f
  return { file, type: meta.httpMetadata?.contentType ?? "application/octet-stream", size }
}

/** the file under a name that says its kind (the bucket's files are named by id alone, and the makers read a kind
 *  from a name): the file itself when its name already does, else a link to it kept beside the bucket */
export function named(dir: string, a: Pick<Asked, "bot" | "id">, f: Found): string | null {
  const ext = EXT[f.type.split(";")[0].trim().toLowerCase()]
  if (!ext) return null
  if (path.extname(f.file).toLowerCase() === ext || (ext === ".jpg" && /\.jpe?g$/i.test(f.file))) return f.file
  const at = path.join(dir, "files", "named", a.bot, `${a.id}${ext}`)
  if (!existsSync(at)) {
    mkdirSync(path.dirname(at), { recursive: true })
    try {
      symlinkSync(f.file, at)
    } catch {
      return existsSync(at) ? at : null
    }
  }
  return at
}

/** the small copy a link asks for: its file and type; null when the original is what to send (it's small already, it
 *  isn't a picture or a video, or the copy couldn't be made) */
export async function small(dir: string, a: Asked, f: Found, make: typeof ensure = ensure): Promise<{ file: string; type: string } | null> {
  if (!a.want) return null
  const video = f.type.startsWith("video/"), picture = f.type.startsWith("image/")
  if (a.want === "light" && (!video || f.size <= SMALL_VIDEO)) return null
  if (a.want === "thumb" && !(video || (picture && f.size > SMALL_PICTURE))) return null
  const src = named(dir, a, f)
  if (!src) return null
  try {
    const made = await make(src, a.want)
    return { file: made.path, type: a.want === "thumb" ? (/\.png$/i.test(made.path) ? "image/png" : /\.webp$/i.test(made.path) ? "image/webp" : "image/jpeg") : "video/mp4" }
  } catch (e) {
    console.error(`raea local cloud: no ${a.want} copy of ${a.bot}/${a.id}: ${(e as Error).message}`)
    return null
  }
}

/** a file sent from disk with its type, in the byte ranges asked (a video seeks and never arrives whole) */
export function stream(req: IncomingMessage, res: ServerResponse, file: string, type: string, cache: string) {
  const size = statSync(file).size
  res.setHeader("content-type", type)
  res.setHeader("accept-ranges", "bytes")
  res.setHeader("cache-control", cache)
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "")
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start > end || start >= size) {
      res.statusCode = 416
      res.setHeader("content-range", `bytes */${size}`)
      return void res.end()
    }
    res.writeHead(206, { "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 })
    return void createReadStream(file, { start, end }).pipe(res)
  }
  res.setHeader("content-length", size)
  if (req.method === "HEAD") return void res.end()
  createReadStream(file).pipe(res)
}

/** a file link answered from disk: true when it was (or was refused), false when it's not one this can answer and the
 *  Worker should. `allowed` asks the Worker whether the link is good (its signature and expiry). */
export async function serveFile(o: { dir: string; allowed: (signed: string) => Promise<boolean>; make?: typeof ensure }, req: IncomingMessage, res: ServerResponse, url: string): Promise<boolean> {
  if (req.method !== "GET" && req.method !== "HEAD") return false
  const a = asked(url)
  if (!a) return false
  const f = found(o.dir, a)
  if (!f) return false
  if (!(await o.allowed(a.signed))) return false
  const s = await small(o.dir, a, f, o.make)
  // a small copy is the same for as long as its file is: the link's own id names the file, so it's kept by the page
  stream(req, res, s?.file ?? f.file, s?.type ?? f.type, s ? "private, max-age=86400" : "private, max-age=300")
  return true
}
