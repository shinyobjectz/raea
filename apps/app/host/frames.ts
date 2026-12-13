// A render's pictures for the feed, each made once beside it and kept (raea media still and sheet): its poster, its
// filmstrip for the timeline and its scrub sheet for a card the pointer moves across. The feed asks for every card's
// poster when it opens, so the work queues, two at a time across the host, and a picture already being made is waited
// on, never made twice.
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { lumaOfPng, probe, raea, sheet } from "./media.ts"
import { MEDIA } from "./paths.ts"

/** A sheet of frames evenly through a render: its URL under /media, how many, a tile's size, the grid's columns. */
export interface Sheet {
  url: string
  count: number
  w: number
  h: number
  cols: number
}

/** Where a picture made from `file` goes: beside it, with `ext` in place of its own extension. Never the file itself
 *  (the filmstrip once replaced only ".mp4", so a .mov's sheet would have been written over the movie). */
export const beside = (file: string, ext: string) => file.replace(/\.[^./\\]+$/, "") + ext

const under = (out: string) => path.relative(MEDIA, out).split(path.sep).join("/")

let running = 0
const waiting: (() => void)[] = []
const making = new Map<string, Promise<unknown>>()

/** `make` for `out`, at most two at once across the host; a second ask while it's being made waits on the first. */
export function once<T>(out: string, make: () => Promise<T>): Promise<T> {
  const was = making.get(out)
  if (was) return was as Promise<T>
  const p = (async () => {
    while (running >= 2) await new Promise<void>((go) => waiting.push(go))
    running++
    try {
      return await make()
    } finally {
      running--
      waiting.shift()?.()
    }
  })().finally(() => making.delete(out))
  making.set(out, p)
  return p
}

async function sheetOnce(file: string, ext: string, count: (duration: number) => number, width: (w: number, h: number) => number): Promise<Sheet> {
  const out = beside(file, ext)
  const meta = `${out}.json`
  if (existsSync(out) && existsSync(meta)) {
    const kept = JSON.parse(readFileSync(meta, "utf8")) as Sheet
    // the address from where the sheet is now, not where it was made: a render moved with its sheet keeps working
    return { ...kept, cols: kept.cols ?? kept.count, url: `/media/${under(out)}` }
  }
  return once(out, async () => {
    const p = await probe(file)
    const n = count(p.duration)
    const s = await sheet(file, n, width(p.video?.width ?? 16, p.video?.height ?? 9), out)
    const r: Sheet = { url: `/media/${under(out)}`, count: n, w: s.w, h: s.h, cols: s.cols }
    writeFileSync(meta, JSON.stringify(r))
    return r
  })
}

/** The filmstrip under a render on its page: a frame a second, up to 120, 128 px wide (NAME.thumbs.jpg). */
export const thumbs = (file: string) => sheetOnce(file, ".thumbs.jpg", (d) => Math.max(1, Math.min(120, Math.ceil(d))), () => 128)

/** What a card in the feed shows as the pointer moves across it (src/feed/WatchMedia.tsx): four frames a second, up to
 *  96, evenly through the render, 320 px wide (200 for a tall one, which the card shows 440 high), on NAME.scrub.jpg. */
export const scrubOf = (file: string) => sheetOnce(file, ".scrub.jpg", (d) => Math.max(2, Math.min(96, Math.ceil(d * 4))), (w, h) => (w >= h ? 320 : 200))

/** Where a poster is looked for: eight frames across the render, away from its first and last moments. */
export const LOOKS = [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.92]

/** Which look makes the poster (Shane 11-11: cards were "often just black"): the one with the most in it, its PNG's
 *  size (a busy picture compresses least) weighed down when it's dark (a mean luma, 16 to 235, under 64: a fade, a
 *  black card), a near-white flash left out unless every look is one. */
export function pickPoster(looks: { bytes: number; luma: number }[]): number {
  const all = looks.map((l, i) => ({ ...l, i }))
  const lit = all.filter((l) => l.luma <= 228)
  const score = (l: { bytes: number; luma: number }) => l.bytes * Math.min(1, Math.max(0, l.luma - 16) / 48)
  return (lit.length ? lit : all).reduce((b, l) => (score(l) > score(b) ? l : b)).i
}

/** A render's poster for a card or a preview, made once beside it (NAME.poster.jpg, 960 px wide): of eight small
 *  frames across it, the one pickPoster takes. Its path under /media. */
export async function posterOf(file: string): Promise<{ media: string }> {
  if (!/\.(mp4|mov|m4v|webm)$/i.test(file) || !existsSync(file)) throw new Error(`no video at ${path.basename(file)}`)
  const out = beside(file, ".poster.jpg")
  if (!existsSync(out)) await once(out, () => makePoster(file, out))
  return { media: under(out) }
}

/** The render's poster set to the frame at `seconds` (raea docs/timeline.feature TL1d): the one the person picked
 *  on the timeline takes the place of the one found for it. */
export async function posterAt(file: string, seconds: number): Promise<{ media: string }> {
  if (!/\.(mp4|mov|m4v|webm)$/i.test(file) || !existsSync(file)) throw new Error(`no video at ${path.basename(file)}`)
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error("which frame? a time in seconds from the film's start")
  const out = beside(file, ".poster.jpg")
  const part = `${out}.${process.pid}.set.jpg`
  try {
    await raea(["media", "still", file, "--at", seconds.toFixed(3), "--width", "960", "-o", part])
    renameSync(part, out)
  } finally {
    rmSync(part, { force: true })
  }
  return { media: under(out) }
}

async function makePoster(file: string, out: string): Promise<void> {
  const { duration } = await probe(file)
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-poster-"))
  // written beside the poster and renamed, so a reader never sees half of it (and no rename crosses volumes)
  const part = `${out}.${process.pid}.jpg`
  try {
    const looks: { at: number; bytes: number; luma: number }[] = []
    for (const [n, k] of LOOKS.entries()) {
      const png = path.join(dir, `${n}.png`)
      const at = Math.max(0, duration * k)
      try {
        await raea(["media", "still", file, "--at", at.toFixed(2), "--width", "240", "-o", png])
        looks.push({ at, bytes: statSync(png).size, luma: lumaOfPng(png) })
      } catch {
        // a frame that can't be read isn't a candidate
      }
    }
    if (!looks.length) throw new Error(`no frame in ${path.basename(file)}`)
    await raea(["media", "still", file, "--at", looks[pickPoster(looks)].at.toFixed(2), "--width", "960", "-o", part])
    renameSync(part, out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(part, { force: true })
  }
}
