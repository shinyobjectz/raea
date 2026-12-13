// A project's assets, for its Source page's Assets tab (Shane 11-09: "under source can we have assets and artifacts
// available as tabs too"): the files in its folder that a project is made from and makes, by folder (media/, brand/,
// refs/, assets/, attachments/, out/), newest first. POST /host/assets lists them; GET /host/asset serves one, from
// inside the project's folder and nowhere else.
import { existsSync, readdirSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { existingProjectDir } from "./projects.ts"
import { sendFile } from "./send-file.ts"
import { probe } from "./media.ts"
import { osWords } from "../src/lib/machine.ts"

type DirOf = (workspace: string, project: string) => Promise<string | null>

/** The folders an asset lives in, in the order the tab shows them. */
export const ASSET_FOLDERS = ["media", "brand", "refs", "assets", "attachments", "out"] as const

export type AssetKind = "image" | "video" | "audio" | "model" | "font" | "doc" | "code" | "other"

export interface Asset {
  /** relative to the project's folder, with / */
  path: string
  name: string
  folder: string
  kind: AssetKind
  size: number
  /** ms since the epoch */
  modified: number
}

const KIND: [RegExp, AssetKind][] = [
  [/\.(png|jpe?g|webp|gif|avif|svg|heic|exr|hdr|tiff?)$/i, "image"],
  [/\.(mp4|mov|webm|m4v|mkv)$/i, "video"],
  [/\.(wav|mp3|aac|m4a|flac|ogg|aiff?|mid|midi)$/i, "audio"],
  [/\.(glb|gltf|fbx|obj|usdz?|blend|ply|splat|spz|vrm)$/i, "model"],
  [/\.(ttf|otf|woff2?)$/i, "font"],
  [/\.(pdf|md|txt|fountain|excalidraw|srt|vtt|csv)$/i, "doc"],
  [/\.(tsx?|jsx?|json|css|html|glsl|wgsl|rs|py)$/i, "code"],
]

export const kindOf = (name: string): AssetKind => KIND.find(([re]) => re.test(name))?.[1] ?? "other"

/** The project's assets, newest first; at most `max`. A folder it hasn't is skipped; dot files and node_modules are. */
export function listIn(dir: string, max = 600): Asset[] {
  const out: Asset[] = []
  const walk = (rel: string, depth: number) => {
    if (depth > 5 || out.length >= max * 2) return
    let names: string[]
    try {
      names = readdirSync(path.join(dir, rel))
    } catch {
      return
    }
    for (const name of names) {
      if (name.startsWith(".") || name === "node_modules") continue
      const r = rel ? `${rel}/${name}` : name
      let s
      try {
        s = statSync(path.join(dir, r))
      } catch {
        continue
      }
      if (s.isDirectory()) walk(r, depth + 1)
      else if (s.isFile()) out.push({ path: r, name, folder: r.split("/")[0], kind: kindOf(name), size: s.size, modified: s.mtimeMs })
    }
  }
  for (const f of ASSET_FOLDERS) if (existsSync(path.join(dir, f))) walk(f, 0)
  return out.sort((a, b) => b.modified - a.modified).slice(0, max)
}

/** POST /host/assets {workspace, project}: its assets; none when this computer hasn't its folder. */
export async function assets(b: { workspace?: unknown; project?: unknown }, dirOf: DirOf = existingProjectDir): Promise<{ assets: Asset[]; dir?: string }> {
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) return { assets: [] }
  return { assets: listIn(dir), dir }
}

/** The file a relative path names inside the folder, or none: never outside it, never a dot file. */
export function inside(dir: string, rel: string): string | null {
  if (!rel || rel.split(/[\\/]/).some((p) => p === ".." || p.startsWith("."))) return null
  const file = path.resolve(dir, rel)
  if (!file.startsWith(path.resolve(dir) + path.sep)) return null
  if (!ASSET_FOLDERS.includes(rel.split("/")[0] as (typeof ASSET_FOLDERS)[number])) return null
  return existsSync(file) && statSync(file).isFile() ? file : null
}

/** GET /host/asset?workspace=W&project=P&path=media/a.png: one of the project's assets. */
export async function asset(req: IncomingMessage, res: ServerResponse, dirOf: DirOf = existingProjectDir): Promise<void> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  const dir = await dirOf(q.get("workspace") ?? "", q.get("project") ?? "").catch(() => null)
  const file = dir ? inside(dir, q.get("path") ?? "") : null
  if (!file) return void ((res.statusCode = 404), res.end("no such asset"))
  sendFile(req, res, file)
}

/** POST /host/asset-length {workspace, project, path}: one of the project's files as the timeline adds it (raea
 *  docs/timeline.feature TL3j): where it is on this computer and how many seconds it runs (a still runs none of its own). */
// a file's loudness, read once while it stays the same file (its size and time): a sound track's clips draw it each
// time the timeline opens
const peaksKept = new Map<string, Promise<number[]>>()

/** POST /host/asset-peaks {workspace, project, path, fps?}: how loud one of the project's sounds or footage is, one
 *  value 0..1 a step (`fps` steps a second, 10 unless asked), for the timeline's clips of it (docs/timeline.feature
 *  TL1c). `path` is relative to the project's folder, or absolute inside it (a sound track's file as /host/sounds
 *  lists it). */
export async function assetPeaks(b: { workspace?: unknown; project?: unknown; path?: unknown; fps?: unknown }, dirOf: DirOf, peaksOf: (file: string, fps: number) => Promise<number[]>): Promise<number[]> {
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const asked = String(b.path ?? "")
  const file = inside(dir, path.isAbsolute(asked) ? path.relative(dir, asked) : asked)
  if (!file) throw new Error(`${asked} isn't one of the project's files`)
  const kind = kindOf(file)
  if (kind !== "audio" && kind !== "video") throw new Error(`${path.basename(file)} has no sound to draw`)
  const fps = Math.min(30, Math.max(1, Math.round(Number(b.fps) || 10)))
  const st = statSync(file)
  const key = `${file}\0${st.size}\0${st.mtimeMs}\0${fps}`
  let got = peaksKept.get(key)
  if (!got) {
    got = peaksOf(file, fps)
    peaksKept.set(key, got)
    got.catch(() => peaksKept.delete(key))
    if (peaksKept.size > 200) peaksKept.delete(peaksKept.keys().next().value!)
  }
  return got
}

export async function assetLength(b: { workspace?: unknown; project?: unknown; path?: unknown }, dirOf: DirOf = existingProjectDir, probeOf: (file: string) => Promise<{ duration: number }> = probe): Promise<{ file: string; seconds: number }> {
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const file = inside(dir, String(b.path ?? ""))
  if (!file) throw new Error(`${String(b.path ?? "")} isn't one of the project's files`)
  const kind = kindOf(file)
  if (kind !== "image" && kind !== "video" && kind !== "audio") throw new Error(`${path.basename(file)} isn't footage, a still or a sound`)
  return { file, seconds: kind === "image" ? 0 : (await probeOf(file)).duration }
}
