// A film again at other settings (Shane 11-16: "make sure export opens a modal that allows us to export to different
// platforms, open in finder, download, or reexport at different settings"), written beside it in NAME.exports/ so the
// Export window lists what was made before. From its composition when it has one: `raea render` at a quality, and at a
// platform's shape with --stage WxH, which a responsive composition lays out at and a fixed-size one ignores (said back,
// with the size it kept). A film with no composition can only be made smaller: `raea media proxy --height`. Either way
// raea's own encoder writes it, signed as every export is.
//
// POST /host/make {op: "exports", media}            {film: {w, h, duration, bytes}, exports: [{media, name, w?, h?, bytes, at}]}
// POST /host/make {op: "reexport", media, tsx?, quality?, shape?, short?}   {media, name, w, h, bytes, said?}
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import { probe as probeFile, raea as runRaea, type Probe } from "./media.ts"
import { bringBackFor } from "./storage/back.ts"
import { osWords } from "../src/lib/machine.ts"
import { rendered } from "./telemetry.ts"

export const QUALITIES = ["draft", "high", "master"] as const
export type Quality = (typeof QUALITIES)[number]
export const SHAPES = ["9:16", "1:1", "4:5", "16:9"] as const
export type Shape = (typeof SHAPES)[number]
/** the short side's sizes a copy can be made at */
export const SHORTS = [2160, 1080, 720, 480] as const

export interface ReexportAsk {
  /** the film's path under the media root, as its item names it */
  media: string
  /** its composition, when it was rendered from one */
  tsx?: string
  quality?: Quality
  shape?: Shape
  /** the short side in pixels (1080 for 1080p, whichever way up) */
  short?: number
}

export interface Made {
  media: string
  name: string
  w?: number
  h?: number
  bytes: number
  at: number
  /** what didn't go as asked (a fixed-size composition kept its size) */
  said?: string
}

interface Deps {
  probe?: (file: string) => Promise<Probe>
  raea?: (args: string[]) => Promise<unknown>
  bringBack?: (tsx: string) => Promise<unknown>
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** The frame a shape asks for, at the film's own short side: 1920x1080 at 9:16 is 1080x1920. */
export function stageOf(shape: Shape, w: number, h: number): { w: number; h: number } {
  const [a, b] = shape.split(":").map(Number)
  const short = Math.min(w, h)
  return a < b ? { w: even(short), h: even((short * b) / a) } : a > b ? { w: even((short * a) / b), h: even(short) } : { w: even(short), h: even(short) }
}

const dirOf = (file: string) => path.join(path.dirname(file), `${path.basename(file, path.extname(file))}.exports`)
const mediaDirOf = (media: string) => path.posix.join(path.posix.dirname(media), `${path.posix.basename(media, path.posix.extname(media))}.exports`)

/** The name it's written under: the film's name, its size, and the quality when one was asked. */
export function nameOf(film: string, w: number, h: number, quality?: Quality): string {
  return `${path.basename(film, path.extname(film))} ${w}x${h}${quality ? ` ${quality}` : ""}.mp4`
}

/** The film's size and length, and what was made of it before, newest first. */
export async function exportsOf(file: string, media: string, d: Deps = {}): Promise<{ film: { w?: number; h?: number; duration: number; bytes: number }; exports: Made[] }> {
  const p = await (d.probe ?? probeFile)(file)
  const dir = dirOf(file)
  const exports = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".mp4") && !f.startsWith("."))
        .map((f) => {
          const s = statSync(path.join(dir, f))
          const size = /(\d+)x(\d+)/.exec(f)
          return { media: path.posix.join(mediaDirOf(media), f), name: f, w: size ? Number(size[1]) : undefined, h: size ? Number(size[2]) : undefined, bytes: s.size, at: s.mtimeMs }
        })
        .sort((a, b) => b.at - a.at)
    : []
  return { film: { w: p.video?.width, h: p.video?.height, duration: p.duration, bytes: statSync(file).size }, exports }
}

/** Makes the copy: rendered from the composition for a quality or a shape, then made smaller for a short side below
 *  its own. Written to a dot-named part first, so a failed run leaves nothing the window would list. */
export async function reexport(file: string, ask: ReexportAsk, d: Deps = {}): Promise<Made> {
  // reported in usage statistics as a render of kind export: time, whether it worked, why not (telemetry.ts rendered)
  const t0 = Date.now()
  return reexportRun(file, ask, d).then(
    (m) => (rendered("export", t0), m),
    (e: unknown) => {
      rendered("export", t0, e)
      throw e
    },
  )
}

async function reexportRun(file: string, ask: ReexportAsk, d: Deps): Promise<Made> {
  const probe = d.probe ?? probeFile
  const run = d.raea ?? runRaea
  if (ask.quality && !QUALITIES.includes(ask.quality)) throw new Error(`quality is ${QUALITIES.join(", ")}`)
  if (ask.shape && !SHAPES.includes(ask.shape)) throw new Error(`shape is ${SHAPES.join(", ")}`)
  const src = await probe(file)
  if (!src.video) throw new Error("this file has no picture to export again")
  const render = !!ask.tsx && !!(ask.quality || ask.shape)
  if ((ask.quality || ask.shape) && !ask.tsx) throw new Error("only a film made from a composition can be exported at another quality or shape; this one can be made smaller")
  const dir = dirOf(file)
  mkdirSync(dir, { recursive: true })
  const parts: string[] = []
  const next = () => (parts.push(path.join(dir, `.part-${process.pid}-${parts.length}.mp4`)), parts.at(-1)!)
  let cur = file
  let size = { w: src.video.width, h: src.video.height }
  let said: string | undefined
  try {
    if (render) {
      const tsx = ask.tsx!
      if (!existsSync(tsx)) throw new Error(osWords("its composition isn't on this Mac any more"))
      await (d.bringBack ?? bringBackFor)(tsx)
      const words = [tsx.replace(/\.tsx$/, ".words.json"), tsx.replace(/(-v\d+)?\.tsx$/, ".words.json"), path.join(path.dirname(tsx), "words.json")].find(existsSync)
      const stage = ask.shape ? stageOf(ask.shape, size.w, size.h) : undefined
      const out = next()
      await run(["render", tsx, "-o", out, ...(words ? ["--words", words] : []), ...(ask.quality ? ["--quality", ask.quality] : []), ...(stage ? ["--stage", `${stage.w}x${stage.h}`] : [])])
      const got = (await probe(out)).video
      if (got) size = { w: got.width, h: got.height }
      if (stage && (size.w !== stage.w || size.h !== stage.h)) said = `Its composition has a fixed size, so this is ${size.w}x${size.h}, not ${ask.shape}. Ask its agent to lay it out for ${ask.shape}.`
      cur = out
    }
    const short = Math.min(size.w, size.h)
    if (ask.short && ask.short < short) {
      // proxy takes the height: for a tall film that's the long side
      const h = even(size.h <= size.w ? ask.short : (ask.short * size.h) / size.w)
      const out = next()
      await run(["media", "proxy", cur, "--height", String(h), "-o", out])
      const got = (await probe(out)).video
      size = got ? { w: got.width, h: got.height } : { w: even((h * size.w) / size.h), h }
      cur = out
    } else if (!render) throw new Error(ask.short ? `it is ${short}p already: raea makes a film smaller, never larger` : "pick a size, shape or quality that differs from the film")
    const name = nameOf(file, size.w, size.h, render ? ask.quality : undefined)
    const to = path.join(dir, name)
    rmSync(to, { force: true })
    renameSync(cur, to)
    return { media: path.posix.join(mediaDirOf(ask.media), name), name, w: size.w, h: size.h, bytes: statSync(to).size, at: statSync(to).mtimeMs, ...(said && { said }) }
  } finally {
    for (const p of parts) rmSync(p, { force: true })
  }
}
