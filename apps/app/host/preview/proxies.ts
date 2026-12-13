// The proxy store (raea docs/preview.feature PV3): every heavy thing's light copies, made once and found again by
// what they were made from. One folder (media/proxies), one index, one way in:
//
//   thumb   a small still (480 px wide): an image itself, a video's frame, a model or a .tsx rendered
//   light   a video's 540-line copy, for playing at once
//   peaks   a sound's loudness in 1,000 steps, for drawing it without decoding it
//   lod     a model at a lower level of detail (PV3c)
//   film    a timed scene rendered for its timeline at a light copy's rate (filmKbps; scene/routes.ts film): counted,
//           swept and cleared with the rest, where it used to be a full render kept beside the store, uncounted
//
// A copy's key is its source's path, size and time with the variant and its options, so an edited source gets new
// copies and the old ones are swept. The store keeps under its limit by dropping what was used longest ago, after
// every copy it makes (not only when Settings is open), and when the disk it is on runs low (under 2 GB free) it
// holds 256 MB at most. A copy made or used in the last minute is never the one dropped: something has it open.
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { readPrefs, writePref } from "../app-prefs.ts"
import { kindOf } from "../assets.ts"
import { pcm, probe, RAEA, raea } from "../media.ts"
import { MEDIA } from "../paths.ts"
import { LIGHT_LINES, type Variant } from "./describe.ts"
import { dropView, fontView, modelView, splatView } from "./views.ts"
import { type ChildProcess, execFile } from "node:child_process"
import os from "node:os"
import { bringBackFor, fetchBack, isPointerSync } from "../storage/back.ts"

export const STORE = () => process.env.RAEA_PROXY_STORE ?? path.join(MEDIA, "proxies")
const INDEX = () => path.join(STORE(), "index.json")
export const DEFAULT_LIMIT = 4 * 1024 ** 3
export const THUMB_WIDTH = 480

/** The frames drawn for playing what isn't rendered yet (raea docs/timeline.feature TL10e): a composition's drafts
 *  of unsaved edits (draft.ts) and a scene's ranges (scene/frames.ts). They are drawn again whenever they're wanted,
 *  so they live here with the copies, under the store's one limit, and go the same way: the least recently played
 *  first. Each is an .mp4 named `<file>-<what>.mp4`, its file's hash first; a dotfile is one being drawn. The file
 *  each hash stands for is in the folder's sources.json, so frames whose file is gone (a version discarded, a scene
 *  deleted) go at the next sweep, as a copy whose source is gone does. */
export const KEPT = { drafts: "drafts", frames: "scene-frames", notes: "note-frames" } as const
/** a kind's files: drawn frames are films; a note's picture (note-frames.ts) is a PNG, with no source to follow */
const keptExt = (k: KeptKind) => (k === "notes" ? ".png" : ".mp4")
export type KeptKind = keyof typeof KEPT
export const keptDir = (k: KeptKind) => path.join(STORE(), KEPT[k])
export interface KeptFile {
  kind: KeptKind
  file: string
  bytes: number
  /** when it was last played: drawing it or playing it again from the store touches it */
  used: number
  /** the file it was drawn from, when known */
  source?: string
}
const SOURCES = (k: KeptKind) => path.join(keptDir(k), "sources.json")
const readSources = (k: KeptKind): Record<string, string> => {
  try {
    return JSON.parse(readFileSync(SOURCES(k), "utf8")) as Record<string, string>
  } catch {
    return {}
  }
}
/** Notes the file a kept name's hash (`head`) stands for: called as its frames are drawn. */
export function keptSource(k: KeptKind, head: string, file: string): void {
  const s = readSources(k)
  if (s[head] === file) return
  s[head] = file
  try {
    mkdirSync(keptDir(k), { recursive: true })
    writeFileSync(SOURCES(k), JSON.stringify(s))
  } catch {
    // unknown, the frames go by age alone
  }
}
export function keptFiles(): KeptFile[] {
  return (Object.keys(KEPT) as KeptKind[]).flatMap((kind) => {
    const dir = keptDir(kind)
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      return []
    }
    const sources = readSources(kind)
    return names
      .filter((n) => n.endsWith(keptExt(kind)) && !n.startsWith("."))
      .flatMap((n) => {
        try {
          const s = statSync(path.join(dir, n))
          const source = sources[n.split("-")[0]]
          return [{ kind, file: path.join(dir, n), bytes: s.size, used: s.mtimeMs, ...(source ? { source } : {}) }]
        } catch {
          return []
        }
      })
  })
}
const keptBy = (files: KeptFile[]) =>
  Object.fromEntries((Object.keys(KEPT) as KeptKind[]).map((k) => [k, files.filter((f) => f.kind === k).reduce((m, f) => ({ bytes: m.bytes + f.bytes, count: m.count + 1 }), { bytes: 0, count: 0 })])) as Record<KeptKind, { bytes: number; count: number }>

export interface Entry {
  key: string
  /** the source's absolute path, and its size and time when the copy was made */
  source: string
  size: number
  time: number
  variant: Variant
  /** what else the copy depends on (a .tsx's frame and props) */
  opts?: string
  /** the project's folder it was asked from, for the list */
  project?: string
  /** the copy, relative to the store */
  file: string
  bytes: number
  made: number
  used: number
}

type Index = Record<string, Entry>

function readIndex(): Index {
  try {
    return JSON.parse(readFileSync(INDEX(), "utf8")) as Index
  } catch {
    return {}
  }
}
function writeIndex(ix: Index) {
  mkdirSync(STORE(), { recursive: true })
  const tmp = `${INDEX()}.${process.pid}.part`
  writeFileSync(tmp, JSON.stringify(ix))
  renameSync(tmp, INDEX())
}

export const keyOf = (source: string, size: number, time: number, variant: Variant, opts = "") => createHash("sha1").update(JSON.stringify([source, size, Math.round(time), variant, opts])).digest("hex").slice(0, 20)

const EXT: Record<Variant, string> = { thumb: ".jpg", light: ".mp4", peaks: ".json", lod: ".glb", still: ".jpg", glb: ".glb", film: ".mp4" }

/** A scene film's bits a pixel a frame: an average bitrate. Constant quality (--quality draft) has no ceiling: on grain
 *  or a path-traced scene's noise it came out 351 Mbit/s at 1080p30, seven times the default render (PR #31's check,
 *  11-14), in a store whose limit then evicts the light copies. The average is a target, not a cap: on the same grain
 *  --kbps 6221 came out 40.9 Mbit/s, 8.4 times smaller than draft; a hard cap is VideoToolbox's DataRateLimits, an
 *  engine follow-up (docs/storage.md). */
export const FILM_BPP = 0.1

/** The film's bitrate (kbps) from the composition's own size and rate as its source registers them (1920x1080 at 30
 *  where it doesn't say): about 6.2 Mbit/s at 1080p30, 1.6 at 960x540. */
export function filmKbps(source: string): number {
  let text = ""
  try {
    text = readFileSync(source, "utf8").slice(0, 256 << 10)
  } catch {
    // unreadable: the default frame
  }
  const num = (k: string, d: number) => Number(new RegExp(`\\b${k}\\s*[=:]\\s*\\{?\\s*(\\d{2,5})\\b`).exec(text)?.[1] ?? d)
  const [w, h, fps] = [num("width", 1920), num("height", 1080), num("fps", 30)]
  return Math.round(Math.min(16_000, Math.max(400, (w * h * Math.min(fps, 120) * FILM_BPP) / 1000)))
}

/** How a copy is made: `out` written from `source`. Tests pass their own. */
export type Makers = Record<Variant, (source: string, out: string, opts: MakeOpts) => Promise<void>>
export interface MakeOpts {
  /** a .tsx's frame, for its still */
  frame?: number
  /** a .tsx wrapper to render in place of the source (a component's or a model's view) */
  view?: string
  /** a level of detail: 1 is half the triangles, 2 a quarter */
  level?: number
}

const PEAK_STEPS = 1000

/** A sound's peaks: the loudest sample in each of `steps` even stretches, 0..1. */
export function peaksOf(samples: Float32Array, steps = PEAK_STEPS): number[] {
  const n = Math.min(steps, Math.max(1, samples.length))
  const out = Array.from({ length: n }, () => 0)
  for (let i = 0; i < samples.length; i++) {
    const k = Math.min(n - 1, Math.floor((i * n) / samples.length))
    const v = Math.abs(samples[i])
    if (v > out[k]) out[k] = v
  }
  return out.map((v) => Math.round(v * 1000) / 1000)
}

/** The still being drawn now: a stage opening stops it (hold), and it's drawn again once the stage has the GPU. */
let inFlight: ChildProcess | null = null
let stopping: ChildProcess | null = null
/** A draw a stage opening stopped: drawn again after the hold. */
class Stopped extends Error {}

/** raea run in the background of the app: low CPU priority, and silent (a played frame makes no sound). */
const background = (args: string[]) =>
  new Promise<void>((ok, fail) => {
    const child = execFile("/usr/bin/nice", ["-n", "15", RAEA(), ...args], { env: { ...process.env, RAEA_AUDIO_MUTE: "1" }, maxBuffer: 64 << 20 }, (err, _out, errOut) => {
      if (inFlight === child) inFlight = null
      if (err && stopping === child) return (stopping = null), fail(new Stopped(`raea ${args[0]}: stopped for a stage opening`))
      return err ? fail(new Error(`raea ${args[0]}: ${String(errOut).trim().split("\n").slice(-2).join(" ") || err}`)) : ok()
    })
    inFlight = child
  })

/** While the person waits on a stage of their own (the page says so as one opens, and again when it is live), no still
 *  is drawn: one being drawn stops and is drawn again after. A hold lapses by itself after a minute. */
let heldUntil = 0
export function hold(ms: number) {
  heldUntil = ms > 0 ? Date.now() + Math.min(ms, 60_000) : 0
  // a still of a heavy scene takes 10 s and more of the GPU the stage is opening on: it stops, and is drawn again after
  if (ms > 0 && inFlight && !stopping) {
    stopping = inFlight
    stopping.kill("SIGTERM")
  }
}
export const held = () => Date.now() < heldUntil
let drawing: Promise<unknown> = Promise.resolve()
/** One drawn still at a time, after any hold. */
function drawn<T>(draw: () => Promise<T>): Promise<T> {
  const run = drawing.then(async () => {
    for (;;) {
      while (held()) await new Promise((r) => setTimeout(r, 300))
      try {
        return await draw()
      } catch (e) {
        if (!(e instanceof Stopped)) throw e
      }
    }
  })
  drawing = run.catch(() => {})
  return run
}

/** One raea run that draws (`args`; failing, `orElse`), in turn with the other stills, stopped by a stage opening and
 *  run again after it. */
export const drawInBackground = (args: string[], orElse?: string[]) => drawn(() => background(args).catch((e) => (e instanceof Stopped || !orElse ? Promise.reject(e) : background(orElse))))

const small = (png: string, out: string) => raea(["media", "still", png, "--width", String(THUMB_WIDTH), "-o", out])

const CONVERTED = /\.(fbx|obj|usd[acz]?|blend|dae|stl)$/i
const SPLAT = /\.(ply|spz|splat)$/i

/** A drawn thing rendered at a frame: a .tsx itself, a model, a splat or a font through its view (a model raea can't
 *  load, through its converted .glb), the view removed again. `width`: made that wide; none, as rendered. */
async function rendered(source: string, out: string, o: MakeOpts, width?: number) {
  const kind = source.endsWith(".tsx") ? "tsx" : kindOf(source)
  const [dir, base] = [path.dirname(source), path.basename(source)]
  const from = kind === "model" && CONVERTED.test(source) ? (await ensure(source, "glb")).path : undefined
  const tag = "still"
  const made = o.view ? null : kind === "font" ? fontView(dir, base, { tag }).file : kind === "model" ? (SPLAT.test(source) ? splatView(dir, base, { tag }).file : modelView(dir, base, { from, tag }).file) : null
  const png = `${out}.full.png`
  const [file, frame] = [o.view ?? made ?? source, String(Math.max(0, Math.round(o.frame ?? 0)))]
  try {
    // drawn as the stage draws it (raea play, offscreen, at the frame): a render of one frame also runs the render's
    // checks, 13 s of an 18 s still of a launch-film set here, against 8 s played. One at a time, at low priority, and
    // not while the person is waiting on a stage of their own (hold): it shares the GPU with the window
    await drawInBackground(["play", file, "--offscreen", "--seek", frame, png], ["render", file, "-o", png, "--frame", frame])
    await raea(["media", "still", png, ...(width ? ["--width", String(width)] : []), "-o", out])
  } finally {
    rmSync(png, { force: true })
    if (made) dropView(made)
  }
}

export const MAKERS: Makers = {
  thumb: async (source, out, o) => {
    const kind = source.endsWith(".tsx") ? "tsx" : kindOf(source)
    if (kind === "image") return void (await small(source, out))
    if (kind === "video") {
      const { duration } = await probe(source)
      return void (await raea(["media", "still", source, "--at", Math.min(1, duration / 2).toFixed(2), "--width", String(THUMB_WIDTH), "-o", out]))
    }
    await rendered(source, out, o, THUMB_WIDTH)
  },
  still: (source, out, o) => rendered(source, out, o),
  light: async (source, out) => void (await raea(["media", "proxy", source, "--height", String(LIGHT_LINES), "-o", out])),
  peaks: async (source, out) => writeFileSync(out, JSON.stringify({ peaks: peaksOf(await pcm(source, 8000)), seconds: (await probe(source)).duration })),
  // a scene's film, drawn in the background with the stills at a light copy's rate (filmKbps), not the default 0.32
  // bits a pixel a frame (about 20 Mbit/s at 1080p30); what the render writes beside its picture goes
  film: async (source, out) => {
    // what a file it names that left this computer to make room would render as is its pointer: it comes back first
    await bringBackFor(source)
    try {
      await drawInBackground(["render", source, "-o", out, "--kbps", String(filmKbps(source))])
    } finally {
      const stem = out.replace(/\.mp4$/, "")
      for (const f of readdirSync(path.dirname(out))) if (path.join(path.dirname(out), f).startsWith(`${stem}.`) && path.join(path.dirname(out), f) !== out) rmSync(path.join(path.dirname(out), f), { recursive: true, force: true })
    }
  },
  // triangles halved a level, textures 1024 px at most (raea media lod: meshoptimizer on the model's own vertices)
  lod: async (source, out, o) => void (await raea(["media", "lod", source, "--level", String(Math.max(1, o.level ?? 1)), "--texture", "1024", "-o", out])),
  // a model raea can't load as the one .glb it can (raea blender run blender/convert.py: Blender, headless; the script
  // comes from raea's library into the folder it runs in)
  glb: (source, out) =>
    new Promise<void>((ok, fail) => {
      // converted from a folder of links to the model's own (its .mtl and textures are found beside it), with the
      // licence note the script asks every model for written there: a preview's copy is not an asset the project
      // ships, so nothing is written into the project
      const work = path.join(os.tmpdir(), `raea-convert-${process.pid}-${path.basename(out, ".glb")}`)
      rmSync(work, { recursive: true, force: true })
      mkdirSync(work, { recursive: true })
      for (const n of readdirSync(path.dirname(source))) if (!n.startsWith(".")) symlinkSync(path.join(path.dirname(source), n), path.join(work, n))
      const at = path.join(work, path.basename(source))
      const note = `${at}.json`
      if (!existsSync(note)) writeFileSync(note, JSON.stringify({ source: "the project's own file, converted for a preview", license: "as the project holds it", credit: "" }))
      execFile(RAEA(), ["blender", "run", "blender/convert.py", at, out], { cwd: work, maxBuffer: 16 << 20, timeout: 10 * 60_000 }, (err, so, se) => {
        rmSync(work, { recursive: true, force: true })
        if (err || !existsSync(out)) return fail(new Error(`${path.basename(source)} couldn't be converted: ${(`${se}${so}`.match(/^(FAILED|REFUSED).*$/m)?.[0] ?? `${se}`.trim().split("\n").slice(-2).join(" ")) || String(err)}`.slice(0, 500)))
        ok()
      })
    }),
}

const making = new Map<string, Promise<Entry>>()

/** Copies are made two at a time (RAEA_PROXY_SLOTS sets another count): a folder of fifty compositions opened at
 *  once started fifty renders, 30 of them running together on a 64 GB Mac until it swapped. What was asked for in the
 *  last moment goes first (it is what is on screen now), in the order it was asked (a list fills from its top). */
const SLOTS = () => Math.max(1, Number(process.env.RAEA_PROXY_SLOTS) || 2)
const MOMENT = 750
let running = 0
let asked = 0
const waiting: { go: () => void; when: number; n: number }[] = []
export async function slot<T>(make: () => Promise<T>, now = Date.now()): Promise<T> {
  if (running >= SLOTS()) await new Promise<void>((go) => waiting.push({ go, when: Math.floor(now / MOMENT), n: asked++ }))
  else running++
  try {
    return await make()
  } finally {
    // the slot passes straight to the next waiter (the newest moment's first), or is given back
    waiting.sort((a, b) => b.when - a.when || a.n - b.n)
    const next = waiting.shift()
    if (next) next.go()
    else running--
  }
}

/** The copy of `source` (an absolute path), if the store has it for the source as it is now. Marks it used. */
export function peek(source: string, variant: Variant, opts = ""): (Entry & { path: string }) | null {
  let s
  try {
    s = statSync(source)
  } catch {
    return null
  }
  const key = keyOf(source, s.size, s.mtimeMs, variant, opts)
  const file = path.join(STORE(), variant, `${key}${EXT[variant]}`)
  if (!existsSync(file)) return null
  const now = new Date()
  // used: the file's access time, so reading a copy never rewrites the index
  try {
    utimesSync(file, now, statSync(file).mtime)
  } catch {
    // a read-only store still serves
  }
  const e = readIndex()[key]
  return { ...(e ?? { key, source, size: s.size, time: s.mtimeMs, variant, file: `${variant}/${key}${EXT[variant]}`, bytes: statSync(file).size, made: statSync(file).mtimeMs, used: now.getTime() }), path: file }
}

/** The newest copy of `source` the store holds of this kind, made from any earlier state of it: a poster for a
 *  scene edited since its still was made (a picture of how it was beats an empty frame while the stage opens).
 *  Marks it used. */
export function newest(source: string, variant: Variant): (Entry & { path: string }) | null {
  const had = Object.values(readIndex())
    .filter((e) => e.source === source && e.variant === variant && existsSync(path.join(STORE(), e.file)))
    .sort((a, b) => b.made - a.made)[0]
  if (!had) return null
  const file = path.join(STORE(), had.file)
  try {
    const now = new Date()
    utimesSync(file, now, statSync(file).mtime)
  } catch {
    // a read-only store still serves
  }
  return { ...had, path: file }
}

/** The copies of `source` of this kind made from its earlier states, dropped (a scene's films of how it was, once the
 *  film of how it is is in). Returns what was freed. */
export function dropEarlier(source: string, variant: Variant, keep: string): { removed: number; bytes: number } {
  const ix = readIndex()
  let removed = 0
  let bytes = 0
  for (const e of Object.values(ix)) {
    if (e.source !== source || e.variant !== variant || e.key === keep) continue
    rmSync(path.join(STORE(), e.file), { force: true })
    delete ix[e.key]
    removed++
    bytes += e.bytes
  }
  if (removed) writeIndex(ix)
  return { removed, bytes }
}

/** What else a copy depends on, as its key holds it (a .tsx's frame, its wrapper, a model's level). */
export const optsOf = (o: MakeOpts) => (o.frame !== undefined || o.view || o.level ? JSON.stringify([o.frame ?? 0, o.view ?? "", o.level ?? 0]) : "")

/** The copy, made if the store hasn't it; one making at a time per copy. */
export async function ensure(source: string, variant: Variant, o: MakeOpts & { project?: string; makers?: Makers } = {}): Promise<Entry & { path: string }> {
  const opts = optsOf(o)
  // a file that left this computer to make room (storage/): the copy made of it before stands in, as a phone keeps its
  // proxy; with none, it comes back from raea's storage to make one
  if (isPointerSync(source)) {
    const kept = newest(source, variant)
    if (kept && (kept.opts ?? "") === opts) return kept
    await fetchBack(source)
  }
  const had = peek(source, variant, opts)
  if (had) return had
  const s = statSync(source)
  const key = keyOf(source, s.size, s.mtimeMs, variant, opts)
  const rel = `${variant}/${key}${EXT[variant]}`
  const file = path.join(STORE(), rel)
  let job = making.get(key)
  if (!job) {
    job = (async () => {
      mkdirSync(path.dirname(file), { recursive: true })
      const tmp = path.join(path.dirname(file), `.${key}.part${EXT[variant]}`)
      try {
        await slot(() => (o.makers ?? MAKERS)[variant](source, tmp, o))
        renameSync(tmp, file)
      } finally {
        rmSync(tmp, { force: true })
      }
      const now = Date.now()
      const e: Entry = { key, source, size: s.size, time: s.mtimeMs, variant, ...(opts ? { opts } : {}), ...(o.project ? { project: o.project } : {}), file: rel, bytes: statSync(file).size, made: now, used: now }
      const ix = readIndex()
      ix[key] = e
      writeIndex(ix)
      // the copy just made is the most recently used: what goes, if anything must, is older
      enforce(key)
      return e
    })()
    making.set(key, job)
    job.then(() => making.delete(key), () => making.delete(key))
  }
  return { ...(await job), path: file }
}

/** Under this much free space on the store's disk, the store holds LOW_BUDGET at most. */
export const LOW_DISK = 2 * 1024 ** 3
export const LOW_BUDGET = 256 * 1024 ** 2
/** a copy used this recently is in use: enforce() leaves it (RAEA_PROXY_IN_USE_MS sets another span, for a test) */
const inUse = () => (process.env.RAEA_PROXY_IN_USE_MS !== undefined ? Number(process.env.RAEA_PROXY_IN_USE_MS) : 60_000)

/** Free bytes on the store's disk (RAEA_PROXY_FREE stands in for it in a test); none known: plenty. */
export function freeBytes(): number {
  if (process.env.RAEA_PROXY_FREE) return Number(process.env.RAEA_PROXY_FREE)
  try {
    const s = statfsSync(existsSync(STORE()) ? STORE() : path.dirname(STORE()))
    return Number(s.bavail) * Number(s.bsize)
  } catch {
    return Infinity
  }
}

/** The store kept within its means, after a copy is made or frames are drawn: under its limit, and under LOW_BUDGET
 *  when the disk is low. The copy just made (`keep`: its key, or a kept file's path) and any used in the last minute
 *  stay whatever the limit: something is opening them. */
export function enforce(keep?: string): { removed: number; bytes: number } | null {
  const held = Object.values(readIndex()).reduce((n, e) => n + e.bytes, 0) + keptFiles().reduce((n, f) => n + f.bytes, 0)
  const max = freeBytes() < LOW_DISK ? Math.min(limit(), LOW_BUDGET) : limit()
  if (held <= max) return null
  return sweep(max, keep, inUse())
}

export const limit = (): number => (typeof readPrefs().proxyLimit === "number" ? (readPrefs().proxyLimit as number) : DEFAULT_LIMIT)

export interface Listing {
  dir: string
  bytes: number
  limit: number
  /** free space on the store's disk, and whether that is low (the store holds 256 MB at most then) */
  free: number
  low: boolean
  /** the copies being made now */
  making: number
  entries: (Entry & { stale: boolean })[]
  /** the frames kept for playing (KEPT): what each kind takes, counted in `bytes` */
  kept: Record<KeptKind, { bytes: number; count: number }>
}

/** A copy is stale when its source is gone or has changed since. */
const stale = (e: Entry) => {
  try {
    const s = statSync(e.source)
    return s.size !== e.size || Math.round(s.mtimeMs) !== Math.round(e.time)
  } catch {
    return true
  }
}

const MEDIA_FILE = /\.(mp4|mov|m4v|webm|mkv|png|jpe?g|gif|webp|heic|tiff?|avif|wav|mp3|m4a|aac|flac|ogg)$/i

/** The file a light copy in the store was made from, when that is a picture, a film or a sound still on this machine
 *  (a .tsx's thumbnail has none: the copy is the picture). null for a file that isn't one of the store's copies. */
export function sourceOfCopy(file: string): string | null {
  const store = path.resolve(STORE())
  const abs = path.resolve(file)
  if (!abs.startsWith(store + path.sep)) return null
  const e = Object.values(readIndex()).find((x) => path.resolve(store, x.file) === abs)
  return e && MEDIA_FILE.test(e.source) && existsSync(e.source) ? e.source : null
}

/** What the store holds, newest use first. */
export function list(): Listing {
  const ix = readIndex()
  const entries = Object.values(ix)
    .filter((e) => existsSync(path.join(STORE(), e.file)))
    .map((e) => ({ ...e, used: Math.max(e.used, statSync(path.join(STORE(), e.file)).atimeMs), stale: stale(e) }))
    .sort((a, b) => b.used - a.used)
  const free = freeBytes()
  const kept = keptBy(keptFiles())
  const bytes = entries.reduce((s, e) => s + e.bytes, 0) + kept.drafts.bytes + kept.frames.bytes
  return { dir: STORE(), bytes, limit: limit(), free, low: free < LOW_DISK, making: making.size, entries, kept }
}

/** Copies dropped: all, or a project's, a variant's, one source's; all of them takes the kept frames too. Returns what
 *  was freed. */
export function clear(f: { project?: string; variant?: Variant; source?: string } = {}): { removed: number; bytes: number } {
  const ix = readIndex()
  let removed = 0
  let bytes = 0
  for (const e of Object.values(ix)) {
    if ((f.project && e.project !== f.project) || (f.variant && e.variant !== f.variant) || (f.source && e.source !== f.source)) continue
    rmSync(path.join(STORE(), e.file), { force: true })
    delete ix[e.key]
    removed++
    bytes += e.bytes
  }
  // everything cleared: the kept frames, and files the index never knew (a making that died)
  if (!f.project && !f.variant && !f.source) {
    for (const k of keptFiles()) {
      rmSync(k.file, { force: true })
      removed++
      bytes += k.bytes
    }
    for (const v of Object.keys(EXT)) {
      let names: string[] = []
      try {
        names = readdirSync(path.join(STORE(), v))
      } catch {
        continue
      }
      for (const n of names) {
        const file = path.join(STORE(), v, n)
        bytes += statSync(file).size
        removed++
        rmSync(file, { force: true })
      }
    }
  }
  writeIndex(ix)
  return { removed, bytes }
}

/** The store tidied: stale copies and files the index doesn't know dropped, then the least recently used, copies and
 *  kept frames alike, until it is under its limit. */
export function sweep(max = limit(), keep?: string, grace = 0): { removed: number; bytes: number } {
  const ix = readIndex()
  let removed = 0
  let bytes = 0
  const drop = (e: Entry) => {
    rmSync(path.join(STORE(), e.file), { force: true })
    delete ix[e.key]
    removed++
    bytes += e.bytes
  }
  for (const e of Object.values(ix)) if (stale(e) || !existsSync(path.join(STORE(), e.file))) drop(e)
  const known = new Set(Object.values(ix).map((e) => e.file))
  for (const v of Object.keys(EXT)) {
    let names: string[] = []
    try {
      names = readdirSync(path.join(STORE(), v))
    } catch {
      continue
    }
    for (const n of names) {
      const f = path.join(STORE(), v, n)
      // a part file left by a making that died (not one being made now: those are minutes old at most)
      if (!known.has(`${v}/${n}`) && Date.now() - statSync(f).mtimeMs > 10 * 60_000) {
        bytes += statSync(f).size
        rmSync(f, { force: true })
        removed++
      }
    }
  }
  const used = (e: Entry) => {
    try {
      return Math.max(e.used, statSync(path.join(STORE(), e.file)).atimeMs)
    } catch {
      return e.used
    }
  }
  const dropKept = (k: KeptFile) => {
    rmSync(k.file, { force: true })
    removed++
    bytes += k.bytes
  }
  // kept frames whose file is gone (a version discarded, a scene deleted) are never played again
  const kept = keptFiles().filter((k) => (k.source && !existsSync(k.source) ? (dropKept(k), false) : true))
  // the copies and the kept frames in one line, the longest unplayed first: a draft played an hour ago goes before a
  // still looked at a minute ago
  interface Held {
    id: string
    bytes: number
    used: number
    drop: () => void
  }
  const left: Held[] = [
    ...Object.values(ix).map((e) => ({ id: e.key, bytes: e.bytes, used: used(e), drop: () => drop(e) })),
    ...kept.map((k) => ({ id: k.file, bytes: k.bytes, used: k.used, drop: () => dropKept(k) })),
  ].sort((a, b) => a.used - b.used)
  let total = left.reduce((s, e) => s + e.bytes, 0)
  const spared = (e: Held) => e.id === keep || (grace > 0 && Date.now() - e.used < grace)
  // one copy that alone brings it under goes before many small ones do: the oldest such (a model's 7 MB level, not
  // the twenty stills made before it)
  // what is spared may alone be over the limit (a light level bigger than a small limit, just made): dropping the
  // rest wouldn't bring it under, so nothing goes until the spared copy is no longer in use
  if (total - left.filter((e) => !spared(e)).reduce((n, e) => n + e.bytes, 0) > max) {
    writeIndex(ix)
    return { removed, bytes }
  }
  const one = total > max ? left.find((e) => !spared(e) && total - e.bytes <= max) : undefined
  if (one) {
    total -= one.bytes
    one.drop()
  }
  for (const e of left) {
    if (total <= max) break
    if (e === one || spared(e)) continue
    total -= e.bytes
    e.drop()
  }
  writeIndex(ix)
  return { removed, bytes }
}

/** POST /host/proxies {op}: list, clear {project?, variant?}, sweep, limit {bytes}. */
/** How long each preview took to go live in the window, as the page timed it from asking the stage to its first
 *  frame: the last hundred here, and a line each in raea's log folder (preview-opens.jsonl) from the app on screen,
 *  so "it's slow to open" has numbers from where it was slow. A headless run keeps them in memory only. */
export interface Opened {
  file: string
  ms: number
  three: boolean
  when: string
  /** each step of the page's opening, ms from its first draw (src/preview/marks.ts): folder, props, view, show, live */
  steps?: Record<string, number>
}
const opens: Opened[] = []
export function opened(o: { file?: unknown; ms?: unknown; three?: unknown; steps?: unknown }): void {
  if (typeof o.file !== "string" || typeof o.ms !== "number" || !Number.isFinite(o.ms) || o.ms < 0) return
  const steps =
    o.steps && typeof o.steps === "object"
      ? Object.fromEntries(Object.entries(o.steps as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])).slice(0, 12))
      : undefined
  const one: Opened = { file: o.file, ms: Math.round(o.ms), three: !!o.three, when: new Date().toISOString(), ...(steps && Object.keys(steps).length ? { steps } : {}) }
  opens.push(one)
  if (opens.length > 100) opens.shift()
  if (process.env.RAEA_APP_HEADLESS === "1" || !process.env.RAEA_APP_BUNDLE) return
  try {
    const dir = path.dirname(process.env.RAEA_LOG ?? path.join(os.homedir(), "Library/Logs/raea/app.log"))
    mkdirSync(dir, { recursive: true })
    appendFileSync(path.join(dir, "preview-opens.jsonl"), `${JSON.stringify(one)}\n`)
  } catch {
    // a log that can't be written loses nothing the person sees
  }
}

export function ask(b: { op?: string; project?: string; variant?: Variant; bytes?: number; ms?: number; file?: string; three?: boolean; steps?: unknown }): Listing & { freed?: { removed: number; bytes: number }; opens?: Opened[] } {
  let freed
  if (b.op === "hold") hold(Number(b.ms) || 0)
  if (b.op === "opened") opened(b)
  if (b.op === "opens") return { ...list(), opens: [...opens] }
  if (b.op === "clear") freed = clear({ project: b.project, variant: b.variant })
  if (b.op === "limit" && typeof b.bytes === "number" && b.bytes >= 0) writePref("proxyLimit", Math.round(b.bytes))
  if (b.op === "sweep" || b.op === "limit") freed = sweep()
  return { ...list(), ...(freed ? { freed } : {}) }
}

export { RAEA }
