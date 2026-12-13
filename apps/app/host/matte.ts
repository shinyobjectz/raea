// A clip's auto cutout (raea docs/timeline.feature TL7l, CapCut's Auto cutout): the part of its file it shows read as
// frames (`raea media still`, a few at once), a matte made of each by Apple's Vision on this Mac (vision.ts: a person,
// or the picture's subject), and the mattes kept as PNGs of the project's (media/matte/<file>-<kind>-<key>/), their
// alpha what is kept, with an index.json the player reads; asked again, the kept ones. A brushed cutout (TL7m,
// CapCut's Custom cutout) is matted from the frame brushed on outwards, each run following the matte beside it. A
// composition's <Video> is matted whole into its media folder's matte/, and wears the mattes (raea's Video matte).
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileOfUrl } from "./colour.ts"
import { compositionMedia, inMediaFolder } from "./media-in.ts"
import { type Probe, probe, raea, rateOf } from "./media.ts"
import { existingProjectDir } from "./projects.ts"
import { type MatteKind, mattes } from "./vision.ts"
import { osWords } from "../src/lib/machine.ts"

/** How wide the frames are read and the mattes kept: a matte is stretched over the picture, so this is its detail. */
export const WIDTH = 512
/** The most frames matted for a clip; a longer one is matted every few frames, each held until the next. */
export const MOST_MATTED = 900
/** Frames read at once, and matted in one run of Vision (which holds a person's matte steady across a run). */
const AT_ONCE = 8, PER_RUN = 120

export interface MatteAsk {
  workspace?: unknown
  project?: unknown
  /** the clip's picture as the player shows it: the film's (/media/...) or a project's file (/host/asset?...) */
  url?: unknown
  /** the part of it the clip shows, in seconds of its file */
  from?: unknown
  to?: unknown
  kind?: unknown
  /** a brushed cutout's (TL7m): the second of its file it was brushed on, and its strokes */
  at?: unknown
  strokes?: unknown
  /** or a composition's footage (its .tsx in the project): its file by its path in the composition's media folder,
   *  matted whole into a folder beside it there */
  tsx?: unknown
  file?: unknown
}

/** A composition's mattes as its <Video>'s matte prop takes them: the folder (a path in its media folder), the
 *  file's rate, one each `every` frames from its start, and how many. */
export interface CompositionMatte {
  dir: string
  fps: number
  every: number
  count: number
}

/** A brush stroke over the picture (TL7m): over what to keep, or with `erase` over what to take out; its width and
 *  points shares of the frame's width and of the frame, from its top left. */
export interface Stroke {
  erase?: boolean
  size: number
  points: [number, number][]
}

/** The strokes as asked, checked: up to 64, each up to 400 points in or near the frame, at least one keeping. */
export function strokesOf(v: unknown): Stroke[] {
  if (!Array.isArray(v) || !v.length || v.length > 64) throw new Error("a brushed cutout is up to 64 strokes brushed over the picture")
  const r4 = (n: number) => Math.round(n * 10000) / 10000
  const near = (n: unknown): n is number => typeof n === "number" && n >= -0.5 && n <= 1.5
  const got = v.map((s: Partial<Stroke> | null) => {
    const points = Array.isArray(s?.points) ? s.points : []
    const size = s?.size
    if (!points.length || points.length > 400 || !points.every((p) => Array.isArray(p) && p.length === 2 && near(p[0]) && near(p[1])) || typeof size !== "number" || !(size > 0 && size <= 0.5))
      throw new Error("a brush stroke is its width and up to 400 points on the picture")
    return { ...(s?.erase === true ? { erase: true } : {}), size: r4(size), points: points.map(([x, y]) => [r4(x), r4(y)] as [number, number]) }
  })
  if (got.every((s) => s.erase)) throw new Error("brush over what to keep, not only over what to take out")
  return got
}

/** The runs of Vision over `count` mattes: in order, PER_RUN at a time; brushed on matte `b`, from it to the end and
 *  then from it back to the start, each run after the first following the matte next to it. */
export function runsOf(count: number, b?: number): { ids: number[]; follow?: number; brushed?: boolean }[] {
  const chunks = (ids: number[]) => Array.from({ length: Math.ceil(ids.length / PER_RUN) }, (_, k) => ids.slice(k * PER_RUN, (k + 1) * PER_RUN))
  const all = Array.from({ length: count }, (_, i) => i)
  if (b === undefined) return chunks(all).map((ids) => ({ ids }))
  const on = chunks(all.slice(b)).map((ids, k) => (k ? { ids, follow: ids[0] - 1 } : { ids, brushed: true }))
  const back = chunks(all.slice(0, b).reverse()).map((ids) => ({ ids, follow: ids[0] + 1 }))
  return [...on, ...back]
}

/** As the player reads it: matte i (from 0) is `${dir}/m{i + 1, five digits}.png`, for frame from + i * every of the
 *  source at `fps`. */
export interface MatteIndex {
  kind: MatteKind
  fps: number
  from: number
  every: number
  count: number
  dir: string
}

export const matteName = (i: number) => `m${String(i + 1).padStart(5, "0")}.png`

type Deps = {
  dirOf?: (workspace: string, project: string) => Promise<string | null>
  probe?: (file: string) => Promise<Probe>
  /** a frame at `at` seconds, `width` px wide, written to `out` */
  still?: (file: string, at: number, width: number, out: string) => Promise<unknown>
  /** each [picture, matte] of the job's file matted */
  vision?: (kind: MatteKind, job: string) => Promise<number>
}

/** POST /host/matte: the clip's mattes made and kept, a file of the project's that indexes them. */
export async function matte(b: MatteAsk, media: string, deps: Deps = {}): Promise<{ path: string; frames: number; read: number; matte?: CompositionMatte }> {
  const kind = String(b.kind ?? "") as MatteKind
  if (kind !== "person" && kind !== "subject" && kind !== "brushed") throw new Error(`a cutout is of a person, of the subject, or brushed: ${JSON.stringify(b.kind)} isn't one`)
  const strokes = kind === "brushed" ? strokesOf(b.strokes) : undefined
  const dirOf = deps.dirOf ?? existingProjectDir
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const into = b.tsx === undefined ? null : compositionMedia(dir, String(b.tsx))
  const source = into ? inMediaFolder(into, String(b.file ?? "")) : await fileOfUrl(String(b.url ?? ""), media, dirOf)
  if (!source) throw new Error(osWords(`${String(into ? b.file : b.url)} isn't a picture on this Mac`))
  const p = await (deps.probe ?? probe)(source)
  if (!p.video) throw new Error(`${path.basename(source)} has no moving picture to cut out`)
  const fps = rateOf(p.video)
  const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or)
  // (a composition's whole file: its <Video> may be trimmed out again later, and wears the matte of whatever it shows)
  const from = into ? 0 : Math.min(p.duration, Math.max(0, num(b.from, 0))), to = into ? p.duration : Math.min(p.duration, Math.max(from, num(b.to, p.duration)))
  const first = Math.floor(from * fps + 1e-6), frames = Math.max(1, Math.ceil(to * fps - 1e-6) - first)
  const every = Math.max(1, Math.ceil(frames / MOST_MATTED))
  const count = Math.floor((frames - 1) / every) + 1
  // the matte brushed on: the frame of those matted nearest the second it was brushed at
  const brushed = strokes && Math.max(0, Math.min(count - 1, Math.round((num(b.at, from) * fps - first) / every)))
  const s = statSync(source)
  const key = createHash("sha1").update(JSON.stringify([source, s.size, s.mtimeMs, first, frames, fps, kind, WIDTH, ...(strokes ? [brushed, strokes] : [])])).digest("hex").slice(0, 10)
  const base = path.basename(source).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "clip"
  const rel = `${into ? "" : "media/"}matte/${base}-${kind}-${key}`
  const root = into ?? dir
  const worn = (m: MatteIndex) => (into ? { matte: { dir: rel, fps: m.fps, every: m.every, count: m.count } } : {})
  const index = path.join(root, rel, "index.json")
  // the index is written last, so one there means every matte is
  if (existsSync(index)) {
    const kept = JSON.parse(readFileSync(index, "utf8")) as MatteIndex
    return { path: `${rel}/index.json`, frames, read: kept.count, ...worn(kept) }
  }
  mkdirSync(path.join(root, rel), { recursive: true })
  const at = (f: number) => Math.min(p.duration - 0.5 / fps, (f + 0.5) / fps)
  const still = deps.still ?? ((f, s, w, o) => raea(["media", "still", f, "--at", s.toFixed(4), "--width", String(w), "-o", o]))
  for (const { ids: run, follow, brushed: on } of runsOf(count, brushed)) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-matte-"))
    try {
      for (let k = 0; k < run.length; k += AT_ONCE) await Promise.all(run.slice(k, k + AT_ONCE).map((n) => still(source, at(first + n * every), WIDTH, path.join(tmp, `f${n}.png`))))
      const job = path.join(tmp, "job.json")
      const seed = on ? { strokes } : follow !== undefined ? { follow: path.join(root, rel, matteName(follow)) } : {}
      writeFileSync(job, JSON.stringify({ kind, frames: run.map((n) => [path.join(tmp, `f${n}.png`), path.join(root, rel, matteName(n))]), ...seed }))
      const wrote = await (deps.vision ?? mattes)(kind, job)
      if (wrote !== run.length) throw new Error(`Vision matted ${wrote} of ${run.length} frames`)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  const made: MatteIndex = { kind, fps, from: first, every, count, dir: rel }
  writeFileSync(index, JSON.stringify(made))
  return { path: `${rel}/index.json`, frames, read: count, ...worn(made) }
}
