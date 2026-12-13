// A clip's faces retouched (raea docs/timeline.feature TL7n, CapCut's Retouch): the part of its file it shows read as
// frames (`raea media still`, a few at once), each frame's faces found by Apple's Vision and smoothed, brightened,
// slimmed and their eyes made bigger by Core Image (face.ts), and the frames encoded with that part's own sound under
// them (`raea media encode`) into a copy kept as a file of the project's (media/retouch/<file>-<key>.mp4, named by the
// source as it is, the part and the amounts). The player shows the copy in the clip's place. Asked again, the kept one.
// A composition's footage is retouched whole into its media folder's retouch/, and its <Video> plays the copy.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileOfUrl } from "./colour.ts"
import { type Retouch, retouchFrames } from "./face.ts"
import { type Probe, pngPixels, probe, RAEA, raea, rateOf } from "./media.ts"
import { compositionMedia, inMediaFolder } from "./media-in.ts"
import { existingProjectDir } from "./projects.ts"
import { osWords } from "../src/lib/machine.ts"

/** The widest the copy is made: a face is retouched at the picture's own size up to this. */
export const WIDEST = 1280
/** The most frames retouched for a clip: a minute at 30 frames a second. */
export const MOST_FRAMES = 1800
/** Frames read at once (each a `raea media still`), and retouched in one run of Vision and Core Image. */
const AT_ONCE = 8, PER_RUN = 48

export interface RetouchAsk {
  workspace?: unknown
  project?: unknown
  /** the clip's picture as the player shows it: the film's (/media/...) or a project's file (/host/asset?...) */
  url?: unknown
  /** the part of it the clip shows, in seconds of its file */
  from?: unknown
  to?: unknown
  /** each from 0 to 1 */
  smooth?: unknown
  brighten?: unknown
  slim?: unknown
  eyes?: unknown
  /** or a composition's footage (its .tsx in the project): its file by its path in the composition's media folder,
   *  retouched whole into a copy kept beside it there */
  tsx?: unknown
  file?: unknown
}

export interface Retouched {
  /** the copy, a file of the project's: the part from `from` seconds of the source, retouched (a composition's: its
   *  path in the composition's media folder, the whole file) */
  path: string
  /** frames of the source it holds, and the faces found across them (a face in each of 10 frames is 10) */
  frames: number
  faces: number
}

/** The amounts asked, each 0 to 1 in hundredths, at least one more than 0. */
export function amountsOf(b: RetouchAsk): Retouch {
  const one = (v: unknown, name: string) => {
    if (v === undefined) return 0
    if (typeof v !== "number" || !(v >= 0 && v <= 1)) throw new Error(`Retouch's ${name} is from 0 to 1: ${JSON.stringify(v)} isn't`)
    return Math.round(v * 100) / 100
  }
  const r = { smooth: one(b.smooth, "smooth"), brighten: one(b.brighten, "brighten"), slim: one(b.slim, "slim"), eyes: one(b.eyes, "eyes") }
  if (!r.smooth && !r.brighten && !r.slim && !r.eyes) throw new Error("Retouch needs one of smooth, brighten, slim or eyes above 0")
  return r
}

/** The copy's size for a picture `w` x `h`: as wide up to WIDEST, its height by its shape, both even (H.264 halves the
 *  colour planes). */
export function sizeOf(w: number, h: number): { w: number; h: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const W = even(Math.min(WIDEST, w || WIDEST))
  return { w: W, h: even((W * (h || (w * 9) / 16)) / (w || WIDEST)) }
}

/** A frame's pixels as `w` x `h` RGBA: a row or column short (a still's height rounded the other way) repeats its
 *  last, one over is left off. */
export function rgbaOf(px: { w: number; h: number; ch: number; data: Buffer }, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(y, px.h - 1)
    for (let x = 0; x < w; x++) {
      const s = (sy * px.w + Math.min(x, px.w - 1)) * px.ch, o = (y * w + x) * 4
      if (px.ch >= 3) (out[o] = px.data[s]), (out[o + 1] = px.data[s + 1]), (out[o + 2] = px.data[s + 2])
      else out[o] = out[o + 1] = out[o + 2] = px.data[s]
      out[o + 3] = 255
    }
  }
  return out
}

/** Frames written to an encoder in turn, then closed: what it made, or why not. */
export interface Encoder {
  write: (frame: Buffer) => Promise<void>
  done: () => Promise<void>
}

type Deps = {
  dirOf?: (workspace: string, project: string) => Promise<string | null>
  probe?: (file: string) => Promise<Probe>
  /** a frame at `at` seconds, `width` px wide, written to `out` */
  still?: (file: string, at: number, width: number, out: string) => Promise<unknown>
  /** the part's sound written to `out`; false with none */
  sound?: (file: string, from: number, to: number, out: string) => Promise<boolean>
  /** each [picture, retouched] of the job's file retouched */
  retouch?: (job: string) => Promise<{ wrote: number; faces: number }>
  encoder?: (out: string, size: { w: number; h: number }, fps: number, audio?: string) => Encoder
}

/** `raea media encode`, raw RGBA on its stdin. */
export function encoder(out: string, size: { w: number; h: number }, fps: number, audio?: string): Encoder {
  const p = spawn(RAEA(), ["media", "encode", "--size", `${size.w}x${size.h}`, "--fps", String(fps), ...(audio ? ["--audio", audio] : []), "-o", out], { stdio: ["pipe", "ignore", "pipe"] })
  let said = ""
  p.stderr.on("data", (d) => (said = (said + String(d)).slice(-2000)))
  const ended = new Promise<void>((ok, fail) => {
    p.on("error", fail)
    p.on("close", (code) => (code === 0 ? ok() : fail(new Error(`raea media encode: ${said.trim() || `exit ${code}`}`))))
  })
  // a write it has stopped taking says why, not EPIPE
  ended.catch(() => undefined)
  p.stdin.on("error", () => undefined)
  return {
    write: (frame) =>
      new Promise((ok, fail) => {
        ended.catch(fail)
        if (p.stdin.write(frame)) ok()
        else p.stdin.once("drain", () => ok())
      }),
    done: () => (p.stdin.end(), ended),
  }
}

/** POST /host/retouch: the clip's part retouched and kept, a file of the project's. */
export async function retouch(b: RetouchAsk, media: string, deps: Deps = {}): Promise<Retouched> {
  const want = amountsOf(b)
  const dirOf = deps.dirOf ?? existingProjectDir
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const into = b.tsx === undefined ? null : compositionMedia(dir, String(b.tsx))
  const source = into ? inMediaFolder(into, String(b.file ?? "")) : await fileOfUrl(String(b.url ?? ""), media, dirOf)
  if (!source) throw new Error(osWords(`${String(into ? b.file : b.url)} isn't a picture on this Mac`))
  const p = await (deps.probe ?? probe)(source)
  if (!p.video) throw new Error(`${path.basename(source)} has no moving picture to retouch`)
  const fps = rateOf(p.video)
  const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or)
  // (a composition's whole file: its <Video> may be trimmed out again later, and plays the copy wherever it starts)
  const from = into ? 0 : Math.min(p.duration, Math.max(0, num(b.from, 0))), to = into ? p.duration : Math.min(p.duration, Math.max(from, num(b.to, p.duration)))
  const first = Math.floor(from * fps + 1e-6), frames = Math.max(1, Math.ceil(to * fps - 1e-6) - first)
  if (frames > MOST_FRAMES)
    throw new Error(
      into
        ? `Retouch takes up to ${MOST_FRAMES} frames (a minute at 30 a second): ${path.basename(source)} has ${frames}, and a composition's footage is retouched whole; cut it shorter first`
        : `Retouch takes up to ${MOST_FRAMES} frames (a minute at 30 a second): this clip shows ${frames}; split it and retouch a part`,
    )
  const size = sizeOf(p.video.width, p.video.height)
  const s = statSync(source)
  const key = createHash("sha1").update(JSON.stringify([source, s.size, s.mtimeMs, first, frames, fps, want, size])).digest("hex").slice(0, 10)
  const base = path.basename(source).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "clip"
  const rel = `${into ? "" : "media/"}retouch/${base}-${key}.mp4`
  const kept = path.join(into ?? dir, rel), said = kept.replace(/\.mp4$/, ".json")
  // what it found is written after the copy is in place, so one there means the copy is whole
  if (existsSync(kept) && existsSync(said)) return { path: rel, ...(JSON.parse(readFileSync(said, "utf8")) as { frames: number; faces: number }) }
  mkdirSync(path.dirname(kept), { recursive: true })
  const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-retouch-"))
  try {
    const still = deps.still ?? ((f, at, w, o) => raea(["media", "still", f, "--at", at.toFixed(4), "--width", String(w), "-o", o]))
    const sound = deps.sound ?? ((f, a, z, o) => raea(["media", "audio", f, "--from", a.toFixed(4), "--to", z.toFixed(4), "-o", o]).then(() => true))
    const wav = path.join(tmp, "sound.wav")
    const heard = p.audio ? await sound(source, first / fps, (first + frames) / fps, wav).catch(() => false) : false
    // made beside where it is kept, so putting it there is a rename on the one disk
    const made = kept.replace(/\.mp4$/, ".part.mp4")
    const enc = (deps.encoder ?? encoder)(made, size, fps, heard ? wav : undefined)
    const at = (f: number) => Math.min(p.duration - 0.5 / fps, (f + 0.5) / fps)
    let faces = 0
    try {
      for (let k = 0; k < frames; k += PER_RUN) {
        const run = Array.from({ length: Math.min(PER_RUN, frames - k) }, (_, i) => k + i)
        for (let j = 0; j < run.length; j += AT_ONCE) await Promise.all(run.slice(j, j + AT_ONCE).map((n) => still(source, at(first + n), size.w, path.join(tmp, `f${n}.png`))))
        // in two runs at once: each frame's faces are found on their own, so the halves don't need each other
        const halves = [run.slice(0, Math.ceil(run.length / 2)), run.slice(Math.ceil(run.length / 2))].filter((h) => h.length)
        const each = await Promise.all(
          halves.map((h, i) => {
            const job = path.join(tmp, `job${i}.json`)
            writeFileSync(job, JSON.stringify({ frames: h.map((n) => [path.join(tmp, `f${n}.png`), path.join(tmp, `r${n}.png`)]), ...want }))
            return (deps.retouch ?? retouchFrames)(job)
          }),
        )
        const got = { wrote: each.reduce((s, g) => s + g.wrote, 0), faces: each.reduce((s, g) => s + g.faces, 0) }
        if (got.wrote !== run.length) throw new Error(`Retouch wrote ${got.wrote} of ${run.length} frames`)
        faces += got.faces
        for (const n of run) {
          await enc.write(rgbaOf(pngPixels(path.join(tmp, `r${n}.png`)), size.w, size.h))
          rmSync(path.join(tmp, `f${n}.png`), { force: true })
          rmSync(path.join(tmp, `r${n}.png`), { force: true })
        }
      }
    } catch (e) {
      await enc.done().catch(() => undefined)
      throw e
    }
    await enc.done()
    if (!faces) throw new Error("Vision found no face in this clip to retouch")
    renameSync(made, kept)
    const found = { frames, faces }
    writeFileSync(said, JSON.stringify(found))
    return { path: rel, ...found }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    rmSync(kept.replace(/\.mp4$/, ".part.mp4"), { force: true })
  }
}
