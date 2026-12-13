// A whiteboard is a file in its project's repo (docs/whiteboards.feature WB2): whiteboards/NAME.excalidraw, Excalidraw's
// own JSON, so it opens in excalidraw.com as it is. Its images aren't base64 inside the JSON: each is a media file
// beside it (whiteboards/NAME.files/ID.png), which the repo's commit sends to LFS by type (repo.ts MEDIA), and the
// scene's `files` name them by path. The page gets them back as data URLs, as Excalidraw wants them.
//
// Saves merge: two at once (a person's edit and an agent's patch) keep every element by id at its higher version, as
// Excalidraw's collaboration reconciles them, so neither save drops the other's work.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"

export interface Scene {
  type?: string
  version?: number
  source?: string
  elements: Element[]
  appState?: Record<string, unknown>
  files: Record<string, SceneFile>
}
export interface Element {
  id: string
  version?: number
  versionNonce?: number
  isDeleted?: boolean
  [k: string]: unknown
}
/** A file as the page has it (dataURL) or as the repo keeps it (path, beside the .excalidraw). */
export interface SceneFile {
  id: string
  mimeType: string
  dataURL?: string
  path?: string
  created?: number
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/svg+xml": "svg" }
const MIME: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]))

/** A whiteboard's file path inside its project, refused if it leaves whiteboards/ or isn't an .excalidraw. */
export function boardPath(dir: string, file: string): string {
  const rel = path.normalize(file)
  if (!rel.startsWith("whiteboards" + path.sep) || !rel.endsWith(".excalidraw") || rel.includes("..")) throw new Error(`not a whiteboard file: ${file}`)
  return path.join(dir, rel)
}

/** Every element by id at its higher version; a tie goes to the lower versionNonce, as Excalidraw's reconcile does. */
export function merge(a: Element[], b: Element[]): Element[] {
  const out = new Map<string, Element>()
  const order: string[] = []
  for (const el of [...a, ...b]) {
    const had = out.get(el.id)
    if (!had) order.push(el.id)
    if (!had || newer(el, had)) out.set(el.id, el)
  }
  return order.map((id) => out.get(id)!)
}
const newer = (x: Element, y: Element) => (x.version ?? 0) > (y.version ?? 0) || ((x.version ?? 0) === (y.version ?? 0) && (x.versionNonce ?? 0) < (y.versionNonce ?? 0))

/** The board as the page wants it (files as data URLs), or null when there's no file yet. */
export async function read(dir: string, file: string): Promise<Scene | null> {
  const at = boardPath(dir, file)
  const text = await readFile(at, "utf8").catch(() => null)
  if (text === null) return null
  const scene = JSON.parse(text) as Scene
  const files: Record<string, SceneFile> = {}
  for (const [id, f] of Object.entries(scene.files ?? {})) {
    if (f.dataURL) files[id] = f
    else if (f.path) {
      const bytes = await readFile(path.join(path.dirname(at), f.path)).catch(() => null)
      if (bytes) files[id] = { id, mimeType: f.mimeType, created: f.created, dataURL: `data:${f.mimeType};base64,${bytes.toString("base64")}` }
    }
  }
  return { ...scene, files }
}

/** Saves `scene` into the board, merged with what's there; its data URL images become files beside it. */
export async function write(dir: string, file: string, scene: Scene): Promise<{ elements: number; files: number }> {
  const at = boardPath(dir, file)
  const base = path.basename(at, ".excalidraw")
  await mkdir(path.dirname(at), { recursive: true })
  const prior = await readFile(at, "utf8").then((t) => JSON.parse(t) as Scene).catch(() => null)
  const files: Record<string, SceneFile> = { ...(prior?.files ?? {}) }
  for (const [id, f] of Object.entries(scene.files ?? {})) {
    if (f.path && !f.dataURL) {
      files[id] = { id, mimeType: f.mimeType, path: f.path, created: f.created }
      continue
    }
    const m = f.dataURL?.match(/^data:([^;,]+)(;base64)?,(.*)$/s)
    if (!m) continue
    const mime = m[1]
    const rel = `${base}.files/${safeId(id)}.${EXT[mime] ?? "bin"}`
    const bytes = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]))
    await mkdir(path.join(path.dirname(at), `${base}.files`), { recursive: true })
    await writeFile(path.join(path.dirname(at), rel), bytes)
    files[id] = { id, mimeType: mime, path: rel, created: f.created }
  }
  const elements = merge(prior?.elements ?? [], scene.elements ?? [])
  const out: Scene = {
    type: "excalidraw",
    version: 2,
    source: "https://raea.io",
    elements,
    appState: { viewBackgroundColor: "#ffffff", ...(prior?.appState ?? {}), ...(scene.appState ?? {}) },
    files,
  }
  // written whole, then moved over the old one: a reader never sees half a board
  const tmp = `${at}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(out, null, 2) + "\n")
  await rename(tmp, at)
  return { elements: elements.length, files: Object.keys(files).length }
}

const safeId = (id: string) => id.replace(/[^\w-]/g, "_")

/** A file's mime type from its name (for files a scene names by path). */
export const mimeOf = (p: string) => MIME[path.extname(p).slice(1).toLowerCase()] ?? "application/octet-stream"
