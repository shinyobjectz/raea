import { existsSync } from "node:fs"
import path from "node:path"

// A library's file has a picture as soon as it is listed, not only once it is indexed: the indexer's poster needs the
// embedding model, and a library whose files were never indexed drew every tile as the word IMAGE (0.1.4, Shane's
// Stay library: 200 pictures on this computer, no tile with one). A picture or a video that is on this computer is drawn from
// the preview's store of light copies (preview/proxies.ts), the one a project's own views use.

/** A source as a listing's rows name it: its label is the start of every row's path */
export interface Placed { label: string; root: string }
export interface Row { path: string; source: string; kind: string; thumb_url?: string | null }

/** The file a row names under its source's folder on this computer; never one outside it, never a dot file. */
export function fileOf(src: Placed, listed: string): string | null {
  const rel = listed.startsWith(`${src.label}/`) ? listed.slice(src.label.length + 1) : ""
  if (!rel || rel.split(/[\\/]/).some((p) => p === ".." || p.startsWith("."))) return null
  const file = path.resolve(src.root, rel)
  return file.startsWith(src.root.endsWith(path.sep) ? src.root : src.root + path.sep) ? file : null
}

/** The rows with a poster each: the indexer's when it has one, else (a picture or a video on this computer) the store's,
 *  asked for by the row's source and path. `placed` says where a source is here, or null. */
export function withPosters<R extends Row>(rows: R[], placed: (source: string) => Placed | null): R[] {
  return rows.map((r) => {
    if (r.thumb_url || (r.kind !== "image" && r.kind !== "video")) return r
    const src = placed(r.source)
    if (!src || !fileOf(src, r.path)) return r
    // the URL ends in a file name with the still's extension: raea's window reads a picture's kind from it
    const name = encodeURIComponent(path.basename(r.path).replace(/\.[^.]*$/, "") || "file")
    return { ...r, thumb_url: `/host/library/thumb/${name}.jpg?${new URLSearchParams({ s: r.source, p: r.path })}` }
  })
}

/** The file a poster's URL names (its `s` and `p`), when it is there. */
export function posterFile(q: URLSearchParams, placed: (source: string) => Placed | null): string | null {
  const src = placed(q.get("s") ?? "")
  const file = src ? fileOf(src, q.get("p") ?? "") : null
  return file && existsSync(file) ? file : null
}
