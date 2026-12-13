// The local cloud's own API, called from the host (migrate.ts, shown.ts): a JSON call into one of its workspaces, and a
// file on this Mac filed in a library as a clone (no copy: run.ts adopt).
import { randomBytes } from "node:crypto"
import path from "node:path"
import type { LocalCloud } from "./run.ts"

/** the Worker's own workspace */
export const HOME = "default"

const MIME: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/mp4", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", pdf: "application/pdf", wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", jsonl: "application/x-ndjson", json: "application/json", md: "text/markdown", txt: "text/plain", glb: "model/gltf-binary" }
export const mimeOf = (name: string) => MIME[path.extname(name).slice(1).toLowerCase()] ?? "application/octet-stream"

/** local file links in what the Worker answers, at the origin this host is at now: a stop keeps its links as they were
 *  signed, and the host's port changes with each start (a shown file's link was dead after one, and its kind unread:
 *  a .md opened in the video player, 11-23). Their signature is over the file, not the origin */
export const hereLinks = (text: string, origin: string) => text.replace(/http:\/\/(?:local|localhost|127\.0\.0\.1)(?::\d+)?(?=\/f\/[a-z0-9_-]{1,80}\/file-[0-9a-f]{24}\b)/g, origin)

export function cloudApi(cloud: Pick<LocalCloud, "fetch" | "files" | "origin">) {
  // the Worker remembers the origin it was reached at and signs file links with it: this host's own, never a made-up one
  const origin = cloud.origin ?? "http://local"
  const call = async <J = any>(ws: string, method: string, p: string, body?: unknown): Promise<J> => {
    const r = await cloud.fetch(new Request(`${origin}${p}`, { method, headers: { "content-type": "application/json", "x-raea-workspace": ws }, body: body === undefined ? undefined : JSON.stringify(body) }))
    const text = await r.text()
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${text.slice(0, 300)}`)
    return (text ? JSON.parse(text) : null) as J
  }
  /** a file filed in a library folder as a clone: its item's id. Its client said outright (or none): left out, the
   *  library files it under any client its name mentions */
  const file = async (ws: string, src: string, at: { library: string; folder: string; name?: string; client: string | null }) => {
    const name = at.name ?? path.basename(src)
    const id = `file-${randomBytes(12).toString("hex")}`
    const o = await cloud.files.adopt(`bots/${ws === HOME ? "library" : `${ws}_library`}/${id}`, src, {
      httpMetadata: { contentType: mimeOf(name), contentDisposition: `inline; filename="${name.replace(/["\\\r\n]/g, "_")}"` },
      // where it came from: the window plays an unchanged original (and v2's light copy of it): serve.ts fileOf
      customMetadata: { filename: name, purpose: "library", source: src },
    })
    return (await call<{ id: string }>(ws, "POST", "/v1/library", { kind: "upload", file: id, name, bytes: o.size, library: at.library, folder: at.folder, client: at.client })).id
  }
  return { call, file }
}
