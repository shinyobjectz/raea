import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { crc32, deflateSync } from "node:zlib"
import { afterEach, beforeEach, expect, test } from "vitest"
import { colourAt, colourOfPixels, fileOfUrl } from "./colour.ts"
import { lumaOfPng, pngPixels } from "./media.ts"

// A colour picked from the picture (raea docs/timeline.feature TL7h): the frame read where the player is, the mean of a
// small patch at the point.

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "raea-colour-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** An RGB PNG of `px(x, y)`, each row under one of PNG's five filters in turn, so reading it undoes them all. */
function png(file: string, w: number, h: number, px: (x: number, y: number) => [number, number, number]) {
  const chunk = (kind: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(kind, "latin1"), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const stride = w * 3
  const rows: number[][] = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => px(x, y)).flat())
  const raw: number[] = []
  rows.forEach((row, y) => {
    const f = y % 5
    const prev = y ? rows[y - 1] : new Array(stride).fill(0)
    raw.push(f)
    for (let i = 0; i < stride; i++) {
      const a = i >= 3 ? row[i - 3] : 0, up = prev[i], c = i >= 3 ? prev[i - 3] : 0
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c)
      const pred = f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? up : c) : 0
      raw.push((row[i] - pred + 256) & 255)
    }
  })
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(raw))), chunk("IEND", Buffer.alloc(0))]))
}

// a green screen on the left half with a person (grey) in a box on the right
const screen = (x: number, y: number): [number, number, number] => (x < 40 ? [(x * 7 + y * 3) % 9, 177 + ((x + y) % 5) - 2, 64] : x > 55 && y > 20 && y < 40 ? [128, 128, 128] : [10, 20, 30])

test("a PNG's pixels come back as written, under each of its filters, and its luma from them", () => {
  const file = path.join(dir, "a.png")
  png(file, 80, 60, screen)
  const p = pngPixels(file)
  expect([p.w, p.h, p.ch]).toEqual([80, 60, 3])
  for (const [x, y] of [[0, 0], [13, 7], [39, 59], [60, 30], [79, 59]]) expect([...p.data.subarray((y * 80 + x) * 3, (y * 80 + x) * 3 + 3)]).toEqual(screen(x, y))
  // one grey all over reads as its luma
  const grey = path.join(dir, "grey.png")
  png(grey, 8, 8, () => [128, 128, 128])
  expect(lumaOfPng(grey)).toBeCloseTo(16 + (219 * 128) / 255, 3)
})

test("the colour at a point is the mean of the round patch there: a noisy screen reads as its green", () => {
  const file = path.join(dir, "a.png")
  png(file, 80, 60, screen)
  const p = pngPixels(file)
  const c = colourOfPixels(p, 0.25, 0.5, 4)
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  expect(r).toBeLessThan(9)
  expect(Math.abs(g - 177)).toBeLessThanOrEqual(1)
  expect(b).toBe(64)
  // on the person: their grey; at a corner, the patch is cut by the edge and still read
  expect(colourOfPixels(p, 0.8, 0.5, 2)).toBe("#808080")
  expect(colourOfPixels(p, 1, 1, 3)).toBe("#0a141e")
})

test("the picture's file is found by its URL in the player: the feed's media, or a project's file; nothing outside", async () => {
  mkdirSync(path.join(dir, "media", "reels"), { recursive: true })
  writeFileSync(path.join(dir, "media", "reels", "a b.mp4"), "")
  const project = path.join(dir, "p")
  mkdirSync(path.join(project, "media"), { recursive: true })
  writeFileSync(path.join(project, "media", "screen.mp4"), "")
  const dirOf = async (w: string, p: string) => (w === "Raea" && p === "p1" ? project : null)
  const m = path.join(dir, "media")
  expect(await fileOfUrl("http://127.0.0.1:5181/media/reels/a%20b.mp4", m, dirOf)).toBe(path.join(m, "reels", "a b.mp4"))
  expect(await fileOfUrl("/host/asset?workspace=Raea&project=p1&path=media%2Fscreen.mp4", m, dirOf)).toBe(path.join(project, "media", "screen.mp4"))
  expect(await fileOfUrl("/media/../p/media/screen.mp4", m, dirOf)).toBeNull()
  expect(await fileOfUrl("/media/reels/none.mp4", m, dirOf)).toBeNull()
  expect(await fileOfUrl("/host/asset?workspace=Other&project=p1&path=media%2Fscreen.mp4", m, dirOf)).toBeNull()
  expect(await fileOfUrl("/host/thumbs", m, dirOf)).toBeNull()
})

test("POST /host/colour reads the frame where the player is in its file and answers the colour at the point", async () => {
  const frame = path.join(dir, "frame.png")
  png(frame, 80, 60, screen)
  const asked: [string, number][] = []
  const deps = {
    fileOf: async (url: string) => (url.endsWith("a.mp4") ? "/films/a.mp4" : null),
    still: async (file: string, at: number, out: string) => (asked.push([file, at]), copyFileSync(frame, out)),
  }
  expect(await colourAt({ url: "/media/a.mp4", at: 2.5, x: 0.8, y: 0.5 }, dir, deps)).toEqual({ color: "#808080" })
  expect(asked).toEqual([["/films/a.mp4", 2.5]])
  await expect(colourAt({ url: "/media/a.mp4", at: 1, x: 1.2, y: 0.5 }, dir, deps)).rejects.toThrow("off the picture")
  await expect(colourAt({ url: "/media/b.mp4", at: 1, x: 0.5, y: 0.5 }, dir, deps)).rejects.toThrow("isn't a picture on this Mac")
  await expect(colourAt({ url: "/media/a.mp4" } as never, dir, deps)).rejects.toThrow("{ url, at, x, y }")
})
