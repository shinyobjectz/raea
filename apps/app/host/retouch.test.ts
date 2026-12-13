import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { deflateSync } from "node:zlib"
import { afterEach, beforeEach, expect, test } from "vitest"
import { rateOf } from "./media.ts"
import { amountsOf, MOST_FRAMES, retouch, rgbaOf, sizeOf, WIDEST } from "./retouch.ts"

// A clip's faces retouched (raea docs/timeline.feature TL7n): its part read, retouched and encoded once into a copy.

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-retouch-"))
  mkdirSync(path.join(dir, "media"))
  writeFileSync(path.join(dir, "media", "take.mp4"), "a film")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const dirOf = async (w: string, p: string) => (w === "Raea" && p === "p1" ? dir : null)
const url = "/host/asset?workspace=Raea&project=p1&path=media/take.mp4"
const film = (duration: number, fps = 30, audio = true, width = 1920) => async () => ({ duration, video: { width, height: (width * 9) / 16, fps }, ...(audio ? { audio: { rate: 48000, channels: 2 } } : {}) })

/** An 8-bit RGB PNG, every pixel `rgb`. */
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const crc = (b: Buffer) => {
    let c = ~0
    for (const x of b) {
      c ^= x
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return ~c >>> 0
  }
  const chunk = (kind: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(kind, 4, "latin1")
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
    return Buffer.concat([head, data, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.from([0, ...Array.from({ length: w }, () => rgb).flat()])))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])
}

function fakes(faces = 1) {
  let shot: Buffer | undefined
  const read: { at: number; width: number }[] = [], runs: number[] = [], heard: [number, number][] = [], wrote: Buffer[] = []
  const made: { out: string; size: { w: number; h: number }; fps: number; audio?: string; closed: boolean } = { out: "", size: { w: 0, h: 0 }, fps: 0, closed: false }
  return {
    read,
    runs,
    heard,
    wrote,
    made,
    still: async (_f: string, at: number, width: number, out: string) => (read.push({ at, width }), writeFileSync(out, "frame")),
    sound: async (_f: string, from: number, to: number, out: string) => (heard.push([from, to]), writeFileSync(out, "sound"), true),
    retouch: async (job: string) => {
      const j = JSON.parse(readFileSync(job, "utf8")) as { frames: [string, string][]; smooth: number; slim: number }
      expect([j.smooth, j.slim]).toEqual([0.4, 0.25])
      runs.push(j.frames.length)
      // a frame 3 px short, as a still's height rounded the other way
      shot ??= png(read[0].width, Math.round((read[0].width * 9) / 16) - 3, [200, 150, 120])
      for (const [from, to] of j.frames) expect(existsSync(from)).toBe(true), writeFileSync(to, shot)
      return { wrote: j.frames.length, faces: faces * j.frames.length }
    },
    encoder: (out: string, size: { w: number; h: number }, fps: number, audio?: string) => {
      Object.assign(made, { out, size, fps, audio })
      return {
        write: async (frame: Buffer) => void wrote.push(frame),
        done: async () => ((made.closed = true), writeFileSync(out, "a retouched film")),
      }
    },
  }
}

test("the amounts are each 0 to 1, at least one above 0", () => {
  expect(amountsOf({ smooth: 0.404, eyes: 1 })).toEqual({ smooth: 0.4, brighten: 0, slim: 0, eyes: 1 })
  expect(() => amountsOf({})).toThrow(/one of smooth, brighten, slim or eyes/)
  expect(() => amountsOf({ slim: 1.2 })).toThrow(/slim is from 0 to 1/)
  expect(() => amountsOf({ smooth: "a lot" })).toThrow(/smooth is from 0 to 1/)
})

test("the copy is as wide as the picture up to the widest, its sides even", () => {
  expect(sizeOf(1920, 1080)).toEqual({ w: WIDEST, h: 720 })
  expect(sizeOf(1080, 1920)).toEqual({ w: 1080, h: 1920 })
  expect(sizeOf(287, 341)).toEqual({ w: 288, h: 342 })
})

test("a frame a row short repeats its last, as RGBA", () => {
  const px = { w: 2, h: 1, ch: 3, data: Buffer.from([1, 2, 3, 4, 5, 6]) }
  expect([...rgbaOf(px, 2, 2)]).toEqual([1, 2, 3, 255, 4, 5, 6, 255, 1, 2, 3, 255, 4, 5, 6, 255])
})

test("each frame the clip shows is retouched once and encoded with its sound into a kept copy", async () => {
  const f = fakes()
  // a second from 2 s in, at 30 fps: frames 60 to 89
  const got = await retouch({ workspace: "Raea", project: "p1", url, from: 2, to: 3, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe: film(10), ...f })
  expect(got).toEqual({ path: expect.stringMatching(/^media\/retouch\/take-[0-9a-f]{10}\.mp4$/), frames: 30, faces: 30 })
  expect(f.read.length).toBe(30)
  expect(f.read.every((r) => r.width === 1280)).toBe(true)
  expect(f.read[0].at).toBeCloseTo(60.5 / 30, 6)
  // its own sound under it, from the same frames
  expect(f.heard).toEqual([[2, 3]])
  expect(f.made.audio).toMatch(/sound\.wav$/)
  expect([f.made.size, f.made.fps, f.made.closed]).toEqual([{ w: 1280, h: 720 }, 30, true])
  expect(f.wrote.length).toBe(30)
  expect(f.wrote.every((b) => b.length === 1280 * 720 * 4)).toBe(true)
  expect([...f.wrote[0].subarray(0, 4)]).toEqual([200, 150, 120, 255])
  // kept, the frames gone, and what was found beside it
  expect(readFileSync(path.join(dir, got.path), "utf8")).toBe("a retouched film")
  expect(existsSync(path.join(dir, got.path.replace(/\.mp4$/, ".part.mp4")))).toBe(false)
  // again: the kept one, nothing read
  expect(await retouch({ workspace: "Raea", project: "p1", url, from: 2, to: 3, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe: film(10), ...f })).toEqual(got)
  expect(f.read.length).toBe(30)
})

test("a long part is retouched in runs; silent footage has no sound laid under", async () => {
  const f = fakes()
  await retouch({ workspace: "Raea", project: "p1", url, from: 0, to: 4, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe: film(10, 30, false, 64), ...f })
  expect(f.runs).toEqual([24, 24, 24, 24, 12, 12])
  expect(f.heard).toEqual([])
  expect(f.made.audio).toBe(undefined)
})

test("a composition's footage is retouched whole, the copy kept in its media folder's retouch/ (TL7n)", async () => {
  mkdirSync(path.join(dir, "films", "media", "clips"), { recursive: true })
  const tsx = path.join(dir, "films", "spot.tsx")
  writeFileSync(tsx, "export default null")
  writeFileSync(path.join(dir, "films", "media", "clips", "take.mp4"), "a take")
  const f = fakes()
  const probed: string[] = []
  const probe = async (file: string) => (probed.push(path.relative(dir, file)), film(2)())
  // (a from and to are left out: its <Video> may be trimmed again, and plays the copy wherever it starts)
  const got = await retouch({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", from: 1, to: 1.5, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe, ...f })
  expect(got).toEqual({ path: expect.stringMatching(/^retouch\/take-[0-9a-f]{10}\.mp4$/), frames: 60, faces: 60 })
  expect(probed).toEqual([path.join("films", "media", "clips", "take.mp4")])
  expect(f.read[0].at).toBeCloseTo(0.5 / 30, 6)
  expect(f.heard).toEqual([[0, 2]])
  expect(readFileSync(path.join(dir, "films", "media", got.path), "utf8")).toBe("a retouched film")
  expect(existsSync(path.join(dir, "media", "retouch"))).toBe(false)
  // again: the kept one
  expect(await retouch({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe, ...f })).toEqual(got)
  expect(f.read.length).toBe(60)
  // too long to take whole, outside the project, or outside its media folder: said
  await expect(retouch({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", smooth: 0.4 }, "/none", { dirOf, probe: film(61), ...fakes() })).rejects.toThrow(/retouched whole; cut it shorter/)
  await expect(retouch({ workspace: "Raea", project: "p1", tsx: path.join(tmpdir(), "elsewhere.tsx"), file: "clips/take.mp4", smooth: 0.4 }, "/none", { dirOf, probe, ...fakes() })).rejects.toThrow(/isn't a composition of this project/)
  await expect(retouch({ workspace: "Raea", project: "p1", tsx, file: "../../media/take.mp4", smooth: 0.4 }, "/none", { dirOf, probe, ...fakes() })).rejects.toThrow(/isn't a picture on this Mac/)
})

test("frames are read and the copy made at the rate their times sit on, where the average is a short clip's, not a phone's", async () => {
  // 90 frames on a 30/1 grid whose track runs a frame long: probed 29.97 on average
  expect(rateOf({ fps: 29.97, frame_rate: "30/1" })).toBe(30)
  expect(rateOf({ fps: 29.97, frame_rate: "30000/1001" })).toBeCloseTo(29.97003, 5)
  // a phone's take, 24 a second on average on a 30 grid: its average
  expect(rateOf({ fps: 24, frame_rate: "30/1" })).toBe(24)
  expect(rateOf({ fps: 25 })).toBe(25)
  expect(rateOf(undefined)).toBe(30)
  const f = fakes()
  const probe = async () => ({ duration: 3, video: { width: 320, height: 180, fps: 29.97, frame_rate: "30/1" } })
  await retouch({ workspace: "Raea", project: "p1", url, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe, ...f })
  expect([f.made.fps, f.read.length]).toEqual([30, 90])
  expect(f.read[89].at).toBeCloseTo(89.5 / 30, 6)
})

test("no face in it, too long, or no picture: said, and nothing kept", async () => {
  const none = fakes(0)
  await expect(retouch({ workspace: "Raea", project: "p1", url, from: 0, to: 1, smooth: 0.4, slim: 0.25 }, "/none", { dirOf, probe: film(10), ...none })).rejects.toThrow(/no face/)
  expect(none.made.closed).toBe(true)
  expect(readdirSync(path.join(dir, "media", "retouch"))).toEqual([])
  await expect(retouch({ workspace: "Raea", project: "p1", url, from: 0, to: (MOST_FRAMES + 30) / 30, smooth: 0.4 }, "/none", { dirOf, probe: film(100), ...fakes() })).rejects.toThrow(/up to 1800 frames/)
  await expect(retouch({ workspace: "Raea", project: "p1", url, smooth: 0.4 }, "/none", { dirOf, probe: async () => ({ duration: 3 }), ...fakes() })).rejects.toThrow(/no moving picture/)
  await expect(retouch({ workspace: "Raea", project: "nope", url, smooth: 0.4 }, "/none", { dirOf, ...fakes() })).rejects.toThrow(/hasn't the project's folder/)
})
