// A cut checked before it's drawn (12-04, round 22: every run missed its budget the same way, a full render of every cut
// and only then dozens of errors, fixed, and everything rendered again). `raea render EDIT.tsx --composition ID --plan
// -o OUT.plan.json` runs each frame through React and layout and gathers the sound, drawing nothing: its plan is a render
// manifest of every frame. `raea goal check --at edit --manifest OUT.plan.json EDIT.tsx` holds the plan to what can be
// known from it:
//
//   floor     its text clipped by the frame or in the app's UI zones, and up too briefly (apps/check/text's rules)
//   frames    text too small, and faces cut by the frame or a split screen's seam
//   place     text over a face, a person or what the shot is about
//   sound     clips cut inside a word or on sound, lines and effects at uneven levels (from each take's words and level)
//   captions  what's said with no caption over it, and a caption that isn't what's said there
//   reading   text up too briefly to read
//
// What the cut says is its voice clips' takes' words, laid where the clips put them. What its frames show is the scene of
// each SOURCE frame a video shows there (the farm's POST /v1/scene, as for an export), mapped through the video's box,
// fit and object-position into the cut's frame: the picture the render would draw, read without drawing it. Each
// source frame's reading is kept under review/scenes/, so a plan checked again asks only for frames it hasn't read.
// What only the export has (the words heard in the mix, its loudness, contrast, blotching) waits for --at render.
//
// A plan's errors stop the renders (raea cloud renders a batch only when every cut's plan passes), so on a plan an error
// is only what the plan knows as exactly as the export's check: floor's text rules, text too small, sound's edit points
// and levels. Place, captions, reading and faces cut by the edge are read from the source frames without the cut's own
// text over them, or held against the takes' words rather than the mix, and on round 22's Body Shop each cut had one
// such error the export's check didn't give (ON_PLAN_WARNS): on a plan they're warnings, and the render's check holds
// them. The plan holds its own cut alone: the project's checks and the goals' job checks (the count, the brief's quotes)
// don't run on it, and a check that can't run (the farm busy) waits instead of failing it.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Clip, Manifest, ManifestVideo } from "./facts.ts"
import * as media from "./media.ts"
import type { Faces, Word } from "./media.ts"
import { busOf } from "./packs/sound.ts"
import type { Scene, Thing } from "./packs/place.ts"

/** a file a plan is checked for: a composition (the plan of one of its compositions) */
export const COMPOSITION = /\.(tsx|jsx|ts|js|mjs)$/i
/** the export a plan is of: OUT.plan.json (or OUT.render.json, OUT.manifest.json) is OUT's */
export const outOf = (plan: string) => media.stem(plan).replace(/\.(plan|render|manifest)$/i, "")

/** checks whose errors are warnings on a plan (frames' faces cut by the edge too, in frames.ts; its text sizes stay
 *  errors): each is read or heard otherwise than the export's check reads and hears it */
export const ON_PLAN_WARNS = new Set(["place", "captions", "reading"])
/** said after each error a plan tells and doesn't hold */
export const PLAN_SOFT = " (on the plan a warning: the render's check holds it)"

/** the width the scene reader reads a frame at (media.ts SIDE), so sizes are the export's */
const SIDE = 540
/** a grid cell's side, as the farm's scene reader makes them (540x960: 27x48) */
const CELL = 20
/** a video under this opacity is fading: what's under it, or over it, is what's seen */
const SEEN = 0.5
/** a thing or a face with less than this share of it inside its video's visible box is out of the shot */
const VISIBLE = 0.25
/** a thing this much covered by a video drawn over it is hidden */
const HIDDEN = 0.75

type Rect = [number, number, number, number]

/** the times a plan's frames are read at: RATE a second, from 0 to its end */
export function samples(m: Manifest, rate = media.RATE): number[] {
  const fps = Number(m.fps) || 30
  const len = Number(m.length) || m.frames?.length || 0
  const n = Math.max(0, Math.ceil((len / fps) * rate - 1e-9))
  return Array.from({ length: n }, (_, i) => i / rate)
}

/** where a picture sw x sh is drawn in a video's box: its fit, then its object-position ([x px, x share of the free
 *  space, y px, y share], centred when unset); `native`: the picture's own size, for fit none and scale-down */
export function drawn(v: ManifestVideo, sw: number, sh: number, native: [number, number] = [sw, sh]): Rect {
  const [bx, by, bw, bh] = v.box
  let dw = bw
  let dh = bh
  const contain = Math.min(bw / sw, bh / sh)
  const fit = v.fit ?? "fill"
  if (fit === "cover" || fit === "contain" || fit === "scale-down" || fit === "none") {
    const s = fit === "cover" ? Math.max(bw / sw, bh / sh) : fit === "contain" ? contain : fit === "none" ? native[0] / sw : Math.min(contain, native[0] / sw)
    dw = sw * s
    dh = sh * s
  }
  const p = v.position ?? [0, 0.5, 0, 0.5]
  return [bx + p[0] + p[1] * (bw - dw), by + p[2] + p[3] * (bh - dh), dw, dh]
}

const meet = (a: Rect, b: Rect): Rect | null => {
  const x0 = Math.max(a[0], b[0])
  const y0 = Math.max(a[1], b[1])
  const x1 = Math.min(a[0] + a[2], b[0] + b[2])
  const y1 = Math.min(a[1] + a[3], b[1] + b[3])
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null
}
const area = (r: Rect | null) => (r ? r[2] * r[3] : 0)

/** what a video shows in a frame: where its picture (`size`, as decoded: rotation applied) is drawn, what of it is seen
 *  in the frame (cut px), and that part of the picture as shares of it ([x, y, w, h], the `crop` read for its scene) */
export type Layer = { v: ManifestVideo; size: [number, number]; draw: Rect; seen: Rect; crop: Rect }

/** the videos a frame shows, bottom first: each drawn by its box, fit and position, cut to what its box (and the box
 *  clipping it) leaves showing in the frame. A fading video (under SEEN) only when nothing else shows */
export function layersOf(videos: ManifestVideo[], W: number, H: number, sizeOf: (v: ManifestVideo) => [number, number] | null): Layer[] {
  const frame: Rect = [0, 0, W, H]
  const opaque = videos.filter((v) => (v.opacity ?? 1) >= SEEN)
  const shown = opaque.length ? opaque : [...videos].sort((a, b) => (b.opacity ?? 1) - (a.opacity ?? 1)).slice(0, 1)
  const out: Layer[] = []
  for (const v of shown) {
    if (!v.box || v.box.length < 4) continue
    const size = sizeOf(v)
    if (!size) continue
    const seen = meet(meet(v.box as Rect, (v.clip as Rect | undefined) ?? frame) ?? [0, 0, 0, 0], frame)
    if (!seen) continue
    const draw = drawn(v, size[0], size[1], size)
    const round = (x: number) => Math.round(x * 1000) / 1000
    const x0 = Math.max(0, (seen[0] - draw[0]) / draw[2])
    const y0 = Math.max(0, (seen[1] - draw[1]) / draw[3])
    const x1 = Math.min(1, (seen[0] + seen[2] - draw[0]) / draw[2])
    const y1 = Math.min(1, (seen[1] + seen[3] - draw[1]) / draw[3])
    if (x1 <= x0 || y1 <= y0) continue
    out.push({ v, size, draw, seen, crop: [round(x0), round(y0), round(x1 - x0), round(y1 - y0)] })
  }
  return out
}

/** the scene read of the part of a source frame a layer shows (its crop, at the reader's size, as the export's reader
 *  sees it: a face half out of the shot is read as the export reads it) */
export type Source = { scene: NonNullable<Scene>; faces: NonNullable<Faces> }

/** what a frame of the cut shows, from the scenes of the parts of the source frames its videos show: each one's things,
 *  faces and person mask mapped through its crop and its drawn box into the cut's frame (SIDE wide), and hidden where a
 *  video is drawn over it. A video's edge inside the frame is a seam (a split screen, a picture in a picture). Null
 *  when no video shows there */
export function compose(all: Layer[], W: number, H: number, sourceOf: (l: Layer) => Source | null): { scene: Scene; faces: Faces } {
  const k = SIDE / Math.min(W, H)
  const w = Math.round(W * k)
  const h = Math.round(H * k)
  const layers = all.flatMap((l) => {
    const src = sourceOf(l)
    return src ? [{ ...l, src }] : []
  })
  if (!layers.length) return { scene: null, faces: null }
  type Read = (typeof layers)[number]
  // a box in a crop's scene, in the cut's pixels
  const toCut = (l: Read, t: readonly unknown[]): Rect => {
    const [x, y, bw, bh] = [0, 1, 2, 3].map((i) => Number(t[i]) || 0)
    const sx = (v: number) => (l.crop[0] + (v / l.src.scene.w) * l.crop[2]) * l.draw[2]
    const sy = (v: number) => (l.crop[1] + (v / l.src.scene.h) * l.crop[3]) * l.draw[3]
    return [l.draw[0] + sx(x), l.draw[1] + sy(y), sx(x + bw) - sx(x), sy(y + bh) - sy(y)]
  }
  const scaled = (r: Rect): [number, number, number, number] => [r[0] * k, r[1] * k, r[2] * k, r[3] * k]
  // what of a box is seen: inside its layer's visible box, and not hidden by a layer over it
  const seenOf = (i: number, b: readonly unknown[]): Rect | null => {
    const l = layers[i]
    const r = toCut(l, b)
    const vis = meet(r, l.seen)
    if (!vis || area(vis) < VISIBLE * area(r)) return null
    for (const o of layers.slice(i + 1)) if (area(meet(vis, o.seen)) >= HIDDEN * area(vis)) return null
    return vis
  }
  const things: Thing[] = []
  const faces: Thing[] = []
  layers.forEach((l, i) => {
    for (const t of l.src.scene.things) {
      const r = seenOf(i, t)
      if (r) things.push([...scaled(r), t[4], t[5]] as Thing)
    }
    for (const f of l.src.scene.faces) {
      const r = seenOf(i, f)
      if (r) faces.push([...scaled(r), "face", Number(f[5] ?? f[4]) || 0] as Thing)
    }
  })
  // the person mask: each cell's centre, in the topmost layer that shows there, read from its crop's grid
  const cols = Math.round(w / CELL)
  const rows = Math.round(h / CELL)
  const people: string[] = []
  for (let r = 0; r < rows; r++) {
    let line = ""
    for (let c = 0; c < cols; c++) {
      const x = ((c + 0.5) / cols) * W
      const y = ((r + 0.5) / rows) * H
      const l = layers.findLast((o) => x >= o.seen[0] && x < o.seen[0] + o.seen[2] && y >= o.seen[1] && y < o.seen[1] + o.seen[3])
      if (!l) {
        line += "0"
        continue
      }
      const g = l.src.scene.grid
      const sc = Math.floor((((x - l.draw[0]) / l.draw[2] - l.crop[0]) / l.crop[2]) * g.cols)
      const sr = Math.floor((((y - l.draw[1]) / l.draw[3] - l.crop[1]) / l.crop[3]) * g.rows)
      line += g.people[sr]?.[sc] ?? "0"
    }
    people.push(line)
  }
  // a video's edge inside the frame: a seam, where it shows over a good part of the frame's other side
  const seams: media.Seam[] = []
  for (const l of layers) {
    const [x, y, sw, sh] = l.seen
    if (sw >= W * 0.5) for (const e of [y, y + sh]) if (e > H * 0.02 && e < H * 0.98) seams.push(["h", Math.round(e * k), sw / W])
    if (sh >= H * 0.5) for (const e of [x, x + sw]) if (e > W * 0.02 && e < W * 0.98) seams.push(["v", Math.round(e * k), sh / H])
  }
  const texts = layers.flatMap((l, i) => (l.src.scene.texts ?? []).flatMap((t) => {
    const r = seenOf(i, t)
    return r ? [[...scaled(r), t[4], t[5]] as [number, number, number, number, string, number]] : []
  }))
  return {
    scene: { w, h, grid: { cols, rows, people }, things, faces, texts },
    faces: { w, h, faces: faces.map((f) => [f[0], f[1], f[2], f[3], f[5]]), seams },
  }
}

/** what a plan's cut says: each voice clip's take's words that fall inside it, laid where the clip puts them (a word
 *  the clip cuts into is said if most of it is inside; the sound pack holds the cut itself) */
export function said(clips: Clip[], fps: number, wordsOf: (src: string) => Word[] | null): Word[] {
  const out: Word[] = []
  for (const c of clips) {
    if (busOf(c) !== "voice") continue
    const ws = wordsOf(c.src)
    if (!ws) continue
    const a = c.at
    const b = c.at + (c.to - c.from) / fps
    for (const w of ws) {
      const inside = Math.min(b, w.end) - Math.max(a, w.start)
      // a word the clip cuts into is heard when much of it is in (a transcriber hears half a word)
      if (inside <= 0 || inside < Math.min(0.12, 0.4 * Math.max(0.01, w.end - w.start))) continue
      const shift = c.from / fps - a
      out.push({ text: w.text, start: Math.max(c.from / fps, w.start + shift), end: Math.min(c.to / fps, w.end + shift) })
    }
  }
  return out.sort((x, y) => x.start - y.start)
}

/** a plan's frames by number */
export function byFrame(m: Manifest): Map<number, NonNullable<Manifest["frames"]>[number]> {
  return new Map((m.frames ?? []).map((f) => [Number(f.frame), f]))
}

type Line = [number, number, number, number, string, number]
/** a text laid out on `n` lines, as the reader reads it: a line each, its words shared out by their letters (where
 *  layout broke it isn't in the manifest, only how many lines it made) */
export function linesOf(text: string, b: number[], n: number): Line[] {
  const words = text.split(/\s+/).filter(Boolean)
  if (n <= 1 || words.length < 2) return [[b[0], b[1], b[2], b[3], text, 1]]
  const k = Math.min(n, words.length)
  const total = words.reduce((s, w) => s + w.length + 1, 0)
  const parts: string[][] = Array.from({ length: k }, () => [])
  let at = 0
  for (const w of words) {
    // each word on the line its middle letter falls on
    parts[Math.min(k - 1, Math.floor(((at + w.length / 2) / total) * k))].push(w)
    at += w.length + 1
  }
  return parts.flatMap((p, l) => (p.length ? [[b[0], b[1] + (b[3] * l) / k, b[2], b[3] / k, p.join(" "), 1] as Line] : []))
}

/** the frame nearest a time, and the text it shows, as the scene reader would read lines: [x, y, w, h, text, score] in
 *  the pixels of a frame `h` high, a text laid out on several lines a line each */
export function textFrames(m: Manifest, at: number[]): { h: number; lines: Line[] }[] {
  const fps = Number(m.fps) || 30
  const H = Number(m.height) || 1920
  const frames = byFrame(m)
  return at.map((t) => {
    const fr = frames.get(Math.round(t * fps))
    const lines = (fr?.text ?? []).filter((x) => (x.opacity ?? 1) > 0.3 && String(x.text ?? "").trim()).flatMap((x) => linesOf(String(x.text).trim(), (x.ink ?? x.box ?? [0, 0, 0, 0]) as number[], Number(x.lines) || 1))
    return { h: H, lines }
  })
}

/** a frame's opaque fills over the whole frame: a cut's backgrounds are on every frame, so a frame with more than the
 *  fewest any frame with a video has holds a card over its videos (an end card), which hides them. (The manifest says
 *  where a fill is, not whether it's over a video or under it.) */
const covers = (fr: NonNullable<Manifest["frames"]>[number] | undefined, W: number, H: number) =>
  (fr?.pictures ?? []).filter((p) => (p.opacity ?? 1) >= 0.9 && p.box && p.box[0] <= 1 && p.box[1] <= 1 && p.box[0] + p.box[2] >= W - 1 && p.box[1] + p.box[3] >= H - 1).length

// ---- the source frames' scenes, read by the farm and kept ------------------------------------------------------------

type Kept = { stamp: string; side: number; at: Record<string, Source> }
/** a read's key in a source's keeping: its second and its crop */
export const readKey = (at: number, crop: Rect) => `${at.toFixed(2)} ${crop.join(",")}`
type Want = { file: string; at: number; crop: Rect }

/** parts of source frames read for a plan, each (file, second, crop) once: from review/scenes/ when read before, else
 *  extracted (several ffmpeg at once where there's a shell) and read by the farm. Unmet when there's no farm here */
export async function sourceScenes(root: string, wants: Want[]): Promise<Map<string, Source>> {
  const out = new Map<string, Source>()
  const byFile = new Map<string, Map<string, Want>>()
  for (const w of wants) byFile.set(w.file, (byFile.get(w.file) ?? new Map()).set(readKey(w.at, w.crop), w))
  const dir = path.join(root, "review", "scenes")
  for (const [file, mine] of byFile) {
    const st = statSync(file)
    const stamp = `${Math.round(st.mtimeMs)} ${st.size}`
    const keep = path.join(dir, `${path.basename(file)}.json`)
    let kept: Kept = { stamp, side: SIDE, at: {} }
    try {
      const k = JSON.parse(readFileSync(keep, "utf8")) as Kept
      if (k.stamp === stamp && k.side === SIDE) kept = k
    } catch {}
    const need = [...mine.entries()].filter(([k]) => !kept.at[k])
    if (need.length) {
      const read = await readAt(file, need.map(([, w]) => w))
      need.forEach(([k], i) => {
        const s = read.scenes[i]
        const f = read.faces[i]
        if (s && f) kept.at[k] = { scene: s, faces: f }
      })
      try {
        mkdirSync(dir, { recursive: true })
        // read again just before writing: a plan of another cut may have read other frames of the same file meanwhile
        try {
          const now = JSON.parse(readFileSync(keep, "utf8")) as Kept
          if (now.stamp === stamp && now.side === SIDE) kept.at = { ...now.at, ...kept.at }
        } catch {}
        const tmp = `${keep}.${process.pid}.tmp`
        writeFileSync(tmp, JSON.stringify(kept))
        renameSync(tmp, keep)
      } catch {}
    }
    for (const k of mine.keys()) if (kept.at[k]) out.set(`${file}@${k}`, kept.at[k])
  }
  return out
}

/** parts of a file's frames (a second and a crop, in shares of the picture), read by the farm's scene reader at the
 *  reader's size, as the export's reader reads that part of the cut's frame */
async function readAt(file: string, wants: Want[]): Promise<{ faces: Faces[]; scenes: Scene[] }> {
  if (!process.env.RAEA_CLOUD_GPU_URL) throw new media.Unmet(`no scene reader on this machine for ${path.basename(file)}'s frames (people, faces and things are read by raea cloud's farm: set RAEA_CLOUD_GPU_URL)`)
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-plan-"))
  try {
    const scale = `scale='if(gt(iw,ih),-2,${SIDE})':'if(gt(iw,ih),${SIDE},-2)'`
    const jpgs = wants.map((_, i) => path.join(dir, `f${String(i + 1).padStart(5, "0")}.jpg`))
    const one = (w: Want, i: number) => {
      const [x, y, cw, ch] = w.crop
      const crop = `crop=iw*${cw}:ih*${ch}:iw*${x}:ih*${y}`
      return ["-v", "error", "-y", "-ss", w.at.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `${crop},${scale}`, "-q:v", "4", jpgs[i]]
    }
    if (process.platform !== "win32" && spawnSync("ffmpeg", ["-version"], { encoding: "utf8" }).status === 0) {
      // eight at a time through the shell: this runtime has only spawnSync, and a plan reads 60-80 frames
      const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
      const lines = wants.map((w, i) => `ffmpeg ${one(w, i).map(q).join(" ")} &${(i + 1) % 8 === 0 ? "\nwait" : ""}`)
      spawnSync("sh", ["-c", `${lines.join("\n")}\nwait`], { encoding: "utf8", maxBuffer: 1 << 24 })
    }
    wants.forEach((w, i) => {
      if (!existsSync(jpgs[i])) media.ffmpeg(one(w, i))
    })
    return await media.readScenes(jpgs.map((j) => (existsSync(j) ? readFileSync(j) : null)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** a video file's picture as decoded: its width and height, swapped when it's stored rotated a quarter turn */
export function pictureOf(file: string): [number, number] | null {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_tags=rotate:stream_side_data=rotation", "-of", "json", file], { encoding: "utf8" })
  try {
    const s = JSON.parse(r.stdout ?? "").streams?.[0]
    if (s?.width) {
      const rot = Math.abs(Number(s.tags?.rotate ?? s.side_data_list?.find((d: { rotation?: number }) => d.rotation !== undefined)?.rotation ?? 0)) % 180
      return rot === 90 ? [s.height, s.width] : [s.width, s.height]
    }
  } catch {}
  const sh = media.shape(file)
  return sh ? [sh.width, sh.height] : null
}

/** the scenes of a plan's frames, RATE a second: each composed from the parts of its videos' source frames it shows
 *  (`file`: a source on this machine, or null) */
export async function planScene(root: string, m: Manifest, file: (src: string) => string | null): Promise<{ rate: number; faces: Faces[]; scenes: Scene[] }> {
  const W = Number(m.width) || 1080
  const H = Number(m.height) || 1920
  const fps = Number(m.fps) || 30
  const at = samples(m)
  const frames = byFrame(m)
  const withVideo = [...frames.values()].filter((f) => f.videos?.length)
  const backgrounds = withVideo.length ? Math.min(...withVideo.map((f) => covers(f, W, H))) : 0
  const missing = new Set<string>()
  const sizes = new Map<string, [number, number] | null>()
  const sizeOf = (v: ManifestVideo) => {
    const f = file(v.src)
    if (!f) {
      missing.add(v.src)
      return null
    }
    if (!sizes.has(f)) sizes.set(f, pictureOf(f))
    return sizes.get(f) ?? null
  }
  const shows = at.map((t) => {
    const fr = frames.get(Math.round(t * fps))
    return covers(fr, W, H) > backgrounds ? [] : layersOf((fr?.videos ?? []) as ManifestVideo[], W, H, sizeOf)
  })
  const wants = shows.flatMap((ls) => ls.map((l) => ({ file: file(l.v.src)!, at: l.v.at, crop: l.crop })))
  if (!wants.length && missing.size) throw new media.Unmet(`the plan's videos aren't on this machine (${[...missing].slice(0, 3).join(", ")}), so what its frames show can't be read`)
  const read = await sourceScenes(root, wants)
  const out = shows.map((ls) => compose(ls, W, H, (l) => read.get(`${file(l.v.src)}@${readKey(l.v.at, l.crop)}`) ?? null))
  return { rate: media.RATE, faces: out.map((o) => o.faces), scenes: out.map((o) => o.scene) }
}

// ---- the floor's text rules, from the plan (apps/check/text's text_runs and text_rules) --------------------------------

export type Run = { text: string; from: number; to: number; box: Rect; boxes: Rect[]; size: number }

/** a text as it stays on screen, from the frame it comes on to the frame it leaves; typing (a text growing into the next)
 *  and counting (only its digits changing) are one run, judged by its last text */
export function textRuns(m: Manifest): Run[] {
  const fps = Number(m.fps) || 30
  const key = (s: string) => s.replace(/[0-9]/g, "").trim().toLowerCase()
  let open: Run[] = []
  const done: Run[] = []
  for (const f of [...(m.frames ?? [])].sort((a, b) => a.frame - b.frame)) {
    const t = Number(f.frame) / fps
    const next: Run[] = []
    for (const x of f.text ?? []) {
      const text = String(x.text ?? "").trim()
      if ((x.opacity ?? 1) <= 0.05 || !text) continue
      const quad = (b?: number[]): Rect | null => (b ? [0, 1, 2, 3].map((i) => Number(b[i]) || 0) as Rect : null)
      const b = quad(x.box) ?? [0, 0, 0, 0]
      const ink = quad(x.ink)
      const k = key(text)
      const i = open.findIndex((r) => {
        const rk = key(r.text)
        return rk === k || (rk !== "" && k.startsWith(rk)) || (k !== "" && rk.startsWith(k) && k.length * 2 > rk.length)
      })
      const r: Run = i >= 0 ? open.splice(i, 1)[0] : { text, from: t, to: t, box: b, boxes: [], size: 0 }
      if (text.length > r.text.length) r.boxes = []
      if (text.length >= r.text.length) {
        r.text = text
        r.box = b
        r.boxes.push(ink ?? b)
      }
      r.to = t + 1 / fps
      r.size = Number(x.size) || 0
      next.push(r)
    }
    done.push(...open)
    open = next
  }
  done.push(...open)
  return done.sort((a, b) => a.from - b.from)
}

/** the zones where text can't go, [top, right, bottom, left] at the frame's width (apps/check/text zones(): default) */
export function zones(w: number, h: number): [number, number, number, number] {
  const r = w / h
  const z: [number, number, number, number] | null = r < 0.7 ? [220, 140, 420, 60] : r < 0.9 ? [110, 60, 170, 60] : r < 1.2 ? [70, 60, 120, 60] : null
  if (!z) return [(120 * h) / 1080, (60 * w) / 1920, (120 * h) / 1080, (60 * w) / 1920]
  return z.map((v) => (v * w) / 1080) as [number, number, number, number]
}

const quote = (s: string) => `“${[...s].slice(0, 40).join("")}”`

/** what `raea check` says of a render's text from its manifest: clipped off the frame (an error), in the app's UI zones
 *  (an error), up too briefly to read (a warning, the reading pack holds it to its words) */
export function textRules(m: Manifest): { level: "error" | "warn"; rule: string; at: number; says: string }[] {
  const w = Number(m.width) || 1080
  const h = Number(m.height) || 1920
  const [zt, zr, zb, zl] = zones(w, h)
  const out: { level: "error" | "warn"; rule: string; at: number; says: string }[] = []
  for (const r of textRuns(m)) {
    const [x, y, bw, bh] = r.box
    const q = quote(r.text)
    const boxes = r.boxes.length ? r.boxes : [r.box]
    const off = ([x, y, bw, bh]: Rect) => x < -1 || y < -1 || x + bw > w + 1 || y + bh > h + 1
    const zoned = ([x, y, bw, bh]: Rect) => y < zt || x + bw > w - zr || y + bh > h - zb || x < zl
    if (boxes.every(off)) out.push({ level: "error", rule: "clipped", at: r.from, says: `${q} runs off the frame (box ${x.toFixed(0)},${y.toFixed(0)} ${bw.toFixed(0)}x${bh.toFixed(0)} in ${w}x${h}); fit it or break the line` })
    else if (boxes.every(zoned)) {
      const [ix, iy, iw, ih] = boxes[boxes.length - 1]
      const edge = iy < zt ? `the top (keep ${zt.toFixed(0)} px clear)` : iy + ih > h - zb ? `the bottom (keep ${zb.toFixed(0)} px clear)` : ix < zl ? `the left (keep ${zl.toFixed(0)} px clear)` : `the right (keep ${zr.toFixed(0)} px clear)`
      out.push({ level: "error", rule: "safe-area", at: r.from, says: `${q} sits in the app's UI zone at ${edge}: its ${r.boxes.length && boxes[boxes.length - 1] !== r.box ? "letters" : "box"} ${ix.toFixed(0)},${iy.toFixed(0)} ${iw.toFixed(0)}x${ih.toFixed(0)} in ${w}x${h}` })
    }
    const words = r.text.split(/\s+/).filter(Boolean).length
    const need = Math.max(1, 0.3 * words)
    const held = r.to - r.from
    if (held + 0.05 < need && r.size >= 24) out.push({ level: "warn", rule: "reading", at: r.from, says: `${q} is on for ${held.toFixed(1)} s; ${words} words need ${need.toFixed(1)} s to read` })
  }
  return out
}

/** the fix a UI-zone finding asks for, said once */
export const ZONE_FIX = "keep text inside the safe area: 220 px from the top, 420 px from the bottom, 140 px from the right and 60 px from the left of a 1080x1920 frame"
