// A file sent as an HTTP answer, with its type and byte ranges (so video and audio seek): the node's own page and media
// (node.ts), and a comment's attachment (attach.ts).
import { createReadStream, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { fetchBack, isPointerSync, markUsed } from "./storage/back.ts"
import { osWords } from "../src/lib/machine.ts"

export const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2", ".mp4": "video/mp4", ".mov": "video/quicktime",
  ".webm": "video/webm", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".mid": "audio/midi",
  ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf",
  ".wasm": "application/wasm",
}

/** A file, with byte ranges so video and audio seek. One that left this computer to make room (storage/back.ts) is brought
 *  back from raea's storage first; every file sent is marked used, so making room lets the least used go first. */
export function sendFile(req: IncomingMessage, res: ServerResponse, file: string) {
  markUsed(file)
  if (!isPointerSync(file)) return send(req, res, file)
  void fetchBack(file).then(
    () => send(req, res, file),
    (e: Error) => void ((res.statusCode = 503), res.end(osWords(`${path.basename(file)} is in raea's storage and couldn't be brought back to this Mac: ${e.message}`))),
  )
}

function send(req: IncomingMessage, res: ServerResponse, file: string) {
  const size = statSync(file).size
  res.setHeader("content-type", TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream")
  res.setHeader("accept-ranges", "bytes")
  // the artifact frame is sandboxed (origin "null"), so its module scripts need CORS, as on the dev server
  res.setHeader("access-control-allow-origin", "*")
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "")
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start > end || start >= size) return void ((res.statusCode = 416), res.setHeader("content-range", `bytes */${size}`), res.end())
    res.writeHead(206, { "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 })
    return void createReadStream(file, { start, end }).pipe(res)
  }
  res.setHeader("content-length", size)
  if (req.method === "HEAD") return void res.end()
  createReadStream(file).pipe(res)
}
