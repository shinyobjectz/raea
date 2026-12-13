// A render's layers (docs/review.feature R2c, R2d): NAME.layers beside NAME.mp4, written by `raea render --layers`.
// The file is one gzip stream: "RAEALAYR", a u32 LE header length, the header JSON (the layer table, the mask's size,
// fps and frame count), then a record per frame: a u32 LE byte length N and N bytes of (u16 value, u16 count) runs,
// row-major over the mask; N = 0 repeats the frame before. Value 0 is no layer, v is layers[v - 1].
// The page's runtime has no DecompressionStream, so the host reads the file once, indexes its frames, and hands the
// page the header and the runs of the frames it asks for.
import { existsSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { MEDIA } from "./paths.ts"

export interface LayerInfo {
  key: string
  kind: "mesh" | "element" | "text" | "image" | "video" | "group"
  name: string
  parent: number | null
  loc: string | null
  use: string[]
  index: number | null
  frames: [number, number]
  src?: string
}

export interface LayersHeader {
  version: number
  video: string
  fps: number
  frames: number
  /** a render of chosen moments (--at): the frame each mask is, in order; a video's masks run from frame 0 */
  at?: number[]
  width: number
  height: number
  mask: { w: number; h: number; scale: number }
  layers: LayerInfo[]
}

interface Read {
  mtime: number
  header: LayersHeader
  data: Buffer
  /** each frame's runs: where they start and how many bytes (a repeat points at the frame it repeats) */
  at: Int32Array
  len: Int32Array
}

const MAGIC = "RAEALAYR"
const cache = new Map<string, Read>()

/** Parses a .layers file's bytes (gzipped). Throws on a file that isn't one. */
export function parseLayers(gz: Buffer): Omit<Read, "mtime"> {
  const data = gunzipSync(gz)
  if (data.subarray(0, 8).toString("latin1") !== MAGIC) throw new Error("not a raea layers file")
  const h = data.readUInt32LE(8)
  const header = JSON.parse(data.subarray(12, 12 + h).toString("utf8")) as LayersHeader
  if (header.version !== 1) throw new Error(`layers version ${header.version}: this app reads version 1`)
  // a parent is written as its key (the engine's writer) or its index: the page reads an index
  const byKey = new Map(header.layers.map((l, i) => [l.key, i]))
  for (const l of header.layers) {
    const p = l.parent as number | string | null
    l.parent = typeof p === "string" ? (byKey.get(p) ?? null) : p
  }
  const at = new Int32Array(header.frames)
  const len = new Int32Array(header.frames)
  let o = 12 + h
  for (let f = 0; f < header.frames; f++) {
    if (o + 4 > data.length) throw new Error(`layers file ends at frame ${f} of ${header.frames}`)
    const n = data.readUInt32LE(o)
    o += 4
    if (n === 0) {
      if (f === 0) throw new Error("layers file: frame 0 repeats nothing")
      at[f] = at[f - 1]
      len[f] = len[f - 1]
    } else {
      // N runs of (u16 value, u16 count): 4 bytes each
      if (o + 4 * n > data.length) throw new Error(`layers file ends inside frame ${f} of ${header.frames}`)
      at[f] = o
      len[f] = 4 * n
      o += 4 * n
    }
  }
  return { header, data, at, len }
}

/** The media's layers file: NAME.layers beside it (posted copies are renamed with it), else the one its render.json
 *  names. Media paths are the page's (renders/x.mp4, under the media folder) or absolute. */
export function layersFileOf(media: string): string | null {
  const file = path.isAbsolute(media) ? media : path.join(MEDIA, media)
  if (!path.isAbsolute(media) && path.relative(MEDIA, file).startsWith("..")) return null
  const beside = file.replace(/\.[^./]+$/, ".layers")
  if (existsSync(beside)) return beside
  const manifest = file.replace(/\.[^./]+$/, ".render.json")
  if (!existsSync(manifest)) return null
  try {
    const named = (JSON.parse(readFileSync(manifest, "utf8")) as { layers?: string }).layers
    const there = named && path.resolve(path.dirname(manifest), named)
    return there && existsSync(there) ? there : null
  } catch {
    return null
  }
}

function load(file: string): Read {
  const mtime = statSync(file).mtimeMs
  const had = cache.get(file)
  if (had && had.mtime === mtime) return had
  const r = { ...parseLayers(readFileSync(file)), mtime }
  cache.set(file, r)
  // a few renders' layers at once: the open item, its other version, the one before
  while (cache.size > 4) cache.delete(cache.keys().next().value!)
  return r
}

/** A frame's runs, flat: value, count, value, count… */
export function runsOf(r: Pick<Read, "data" | "at" | "len" | "header">, frame: number): number[] {
  const f = Math.max(0, Math.min(r.header.frames - 1, Math.floor(frame)))
  const out: number[] = []
  for (let o = r.at[f], end = r.at[f] + r.len[f]; o + 4 <= end; o += 4) out.push(r.data.readUInt16LE(o), r.data.readUInt16LE(o + 2))
  return out
}

/** POST /host/layers: { media } answers the header, or null when the render has no layers; { media, frames } answers
 *  those frames' runs instead (32 at most). */
export function layers(b: { media?: string; frames?: number[] }): { header?: LayersHeader | null; runs?: Record<number, number[]> } {
  if (!b.media) throw new Error("which media")
  const file = layersFileOf(b.media)
  if (!file) return b.frames?.length ? { runs: {} } : { header: null }
  const r = load(file)
  if (!b.frames?.length) return { header: r.header }
  const runs: Record<number, number[]> = {}
  for (const f of b.frames.slice(0, 32)) runs[f] = runsOf(r, f)
  return { runs }
}
