import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { inflateSync } from "node:zlib"

// The host's media work on raea's own verbs (raea media, and raea ffmpeg/ffprobe for the command lines it reads), so
// the feed needs no ffmpeg installed: raea.app ships raea and nothing else (docs/app.feature AP6). No ffmpeg binary is
// involved; x264 (GPL) stays out of the app.

export const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** raea with these args, its stdout as bytes */
export const raea = (args: string[]) =>
  new Promise<Buffer>((ok, fail) =>
    execFile(RAEA(), args, { encoding: "buffer", maxBuffer: 256 << 20 }, (err, out, errOut) => (err ? fail(new Error(`raea ${args[0]} ${args[1] ?? ""}: ${errOut.toString() || err}`)) : ok(out))),
  )

export interface Probe {
  duration: number
  /** fps: frames over the track's length, snapped to a standard rate; frame_rate: the rate its frames' times sit on,
   *  as ffprobe's r_frame_rate writes it (30/1, 30000/1001) */
  video?: { width: number; height: number; fps: number; frame_rate?: string }
  audio?: { rate: number; channels: number }
}

/** The rate a picture's frames sit on, to read them and make a copy of it by: its frame_rate where that is within 1%
 *  of its average, else its average. A short clip's average is thrown off by its last frame's length (90 frames on a
 *  30/1 grid probe as 29.97, and a copy made at that runs a frame behind by 1.5 s); a phone's variable-rate take
 *  (24 a second on average on a 30 grid) keeps its average. */
export function rateOf(v: { fps: number; frame_rate?: string } | undefined): number {
  const avg = v?.fps || 30
  const m = /^(\d+)\/(\d+)$/.exec(v?.frame_rate ?? "")
  const grid = m ? Number(m[1]) / Number(m[2]) : NaN
  return Number.isFinite(grid) && grid > 0 && Math.abs(grid - avg) / avg < 0.01 ? grid : avg
}

/** duration, picture size and sound (`raea media probe`) */
export async function probe(file: string): Promise<Probe> {
  return JSON.parse((await raea(["media", "probe", file])).toString()) as Probe
}

/** One still a second (the frame at 0 s, 1 s, ...) as s0001.png, s0002.png, ... in `dir` (ffmpeg's fps=1). */
export async function stillsEverySecond(file: string, dir: string): Promise<void> {
  const { duration } = await probe(file)
  const n = Math.max(1, Math.ceil(duration))
  const one = (i: number) => raea(["media", "still", file, "--at", Math.min(i, Math.max(0, duration - 0.05)).toFixed(2), "-o", path.join(dir, `s${String(i + 1).padStart(4, "0")}.png`)])
  // a few at once: each is its own decode
  for (let i = 0; i < n; i += 4) await Promise.all([i, i + 1, i + 2, i + 3].filter((k) => k < n).map(one))
}

/** The sound, mono at `rate`, as samples -1..1 (`raea media audio`'s f32le). */
export async function pcm(file: string, rate: number): Promise<Float32Array> {
  const b = await raea(["media", "audio", file, "--rate", String(rate), "--mono", "-o", "-"])
  const out = new Float32Array(Math.floor(b.length / 4))
  for (let i = 0; i < out.length; i++) out[i] = b.readFloatLE(i * 4)
  return out
}

/** `n` frames evenly through the file, `width` px wide, on one sheet (`raea media sheet`): its grid's columns and rows,
 *  and a tile's size. */
export async function sheet(file: string, n: number, width: number, out: string): Promise<{ cols: number; rows: number; w: number; h: number }> {
  const [r, p] = await Promise.all([raea(["media", "sheet", file, "--n", String(n), "--width", String(width), "-o", out]), probe(file)])
  const made = JSON.parse(r.toString().trim().split("\n").pop()!) as { tiles: number; width: number; height: number }
  const v = p.video ?? { width: width, height: width }
  const h = Math.round((width * v.height) / v.width)
  const cols = Math.max(1, Math.round(made.width / width))
  return { cols, rows: Math.max(1, Math.round(made.height / h)), w: width, h }
}

/** A PNG's pixels, its filters undone: `ch` bytes a pixel, row after row. 8-bit, non-interlaced gray, gray and alpha,
 *  RGB or RGBA (what raea media still writes). */
export function pngPixels(file: string): { w: number; h: number; ch: number; data: Buffer } {
  const b = readFileSync(file)
  let at = 8
  let w = 0, h = 0, depth = 0, type = 0, interlace = 0
  const idat: Buffer[] = []
  while (at < b.length) {
    const len = b.readUInt32BE(at)
    const kind = b.toString("latin1", at + 4, at + 8)
    const data = b.subarray(at + 8, at + 8 + len)
    if (kind === "IHDR") [w, h, depth, type, interlace] = [data.readUInt32BE(0), data.readUInt32BE(4), data[8], data[9], data[12]]
    else if (kind === "IDAT") idat.push(data)
    else if (kind === "IEND") break
    at += 12 + len
  }
  const ch = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[type]
  if (depth !== 8 || !ch || interlace) throw new Error(`${file}: a ${depth}-bit PNG of type ${type}${interlace ? ", interlaced" : ""} isn't read here`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * ch
  const out = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const row = out.subarray(y * stride, (y + 1) * stride), prev = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? row[x - ch] : 0, up = prev[x], c = x >= ch ? prev[x - ch] : 0
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c)
      const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? up : c) : 0
      row[x] = (src[x] + pred) & 255
    }
  }
  return { w, h, ch, data: out }
}

/** A PNG's mean luma, 0 to 255, as ffmpeg's signalstats YAVG reads it (BT.601, limited range). 8-bit, non-interlaced
 *  gray, RGB or RGBA (what raea media still writes). */
export function lumaOfPng(file: string): number {
  const { w, h, ch, data } = pngPixels(file)
  let sum = 0
  for (let i = 0; i < w * h * ch; i += ch) sum += ch < 3 ? 16 + (219 * data[i]) / 255 : 16 + (65.481 * data[i] + 128.553 * data[i + 1] + 24.966 * data[i + 2]) / 255
  return sum / (w * h)
}
