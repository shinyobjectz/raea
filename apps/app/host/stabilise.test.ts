import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import type { Gray, Steady } from "./shake.ts"
import { stabilise, steadyTsx } from "./stabilise.ts"

// A composition's footage held steady (raea docs/timeline.feature TL7k): its whole file read, the moves kept in its
// media folder's steady/, and a steadied copy beside them that its <Video> plays.

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-steady-"))
  mkdirSync(path.join(dir, "films", "media", "clips"), { recursive: true })
  writeFileSync(path.join(dir, "films", "spot.tsx"), "export default null")
  writeFileSync(path.join(dir, "films", "media", "clips", "take.mp4"), "a take")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const dirOf = async (w: string, p: string) => (w === "Raea" && p === "p1" ? dir : null)
// 2 s at 30 fps; each frame a texture shifted a pixel more than the one before
const probe = async () => ({ duration: 2, video: { width: 640, height: 360, fps: 30 } })
const frame = async (_file: string, at: number): Promise<Gray> => {
  const w = 64, h = 36, k = Math.round(at * 30 - 0.5)
  return { w, h, data: Uint8Array.from({ length: w * h }, (_, i) => 128 + Math.round(90 * Math.sin(((i % w) + k) * 0.7) * Math.cos(Math.floor(i / w) * 0.9))) }
}

test("a composition's footage: its whole file read, the moves kept in its media folder, and a steadied copy made once", async () => {
  const made: { media: string; file: string; out: string; from: number; at: number }[] = []
  const copy = async (media: string, file: string, held: Steady, _p: unknown, out: string) => {
    made.push({ media, file, out, from: held.from, at: held.at.length })
    writeFileSync(out, "a copy")
  }
  const tsx = path.join(dir, "films", "spot.tsx")
  const got = await stabilise({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", level: "most", from: 0.5, to: 1 }, path.join(dir, "feed"), { dirOf, probe, frame, copy })
  // the whole file, whatever part was asked: the <Video> may be trimmed out later
  expect(got.frames).toBe(60)
  expect(got.path).toMatch(/^steady\/take-most-[0-9a-f]{10}\.json$/)
  expect(got.copy).toBe(got.path.replace(/\.json$/, ".mp4"))
  const media = path.join(dir, "films", "media")
  expect(existsSync(path.join(media, got.path))).toBe(true)
  expect(made).toEqual([{ media, file: "clips/take.mp4", out: path.join(media, got.copy!), from: 0, at: 60 }])
  // asked again: the kept moves and copy, nothing made
  expect(await stabilise({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", level: "most" }, path.join(dir, "feed"), { dirOf, probe, frame, copy })).toEqual(got)
  expect(made.length).toBe(1)
  // a copy lost is made again from the kept moves
  rmSync(path.join(media, got.copy!))
  await stabilise({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", level: "most" }, path.join(dir, "feed"), { dirOf, probe, frame, copy })
  expect(made.length).toBe(2)
  // a composition outside the project, or a file outside its media folder, isn't read
  await expect(stabilise({ workspace: "Raea", project: "p1", tsx: path.join(tmpdir(), "elsewhere.tsx"), file: "clips/take.mp4", level: "most" }, "", { dirOf, probe, frame, copy })).rejects.toThrow(/isn't a composition of this project/)
  await expect(stabilise({ workspace: "Raea", project: "p1", tsx, file: "../spot.tsx", level: "most" }, "", { dirOf, probe, frame, copy })).rejects.toThrow(/isn't a picture on this Mac/)
})

test("the copy's composition moves each frame of the file as the player does", () => {
  const held: Steady = { level: "most", fps: 30, from: 0, at: [[0.012345, -0.02, 0.5], [0, 0, 0]], zoom: 1.08 }
  const tsx = steadyTsx("clips/take.mp4", held, { w: 640, h: 360, fps: 30, frames: 60 })
  expect(tsx).toContain('<Video src={staticFile("clips/take.mp4")}')
  expect(tsx).toContain("const AT: [number, number, number][] = [[0.0123,-0.02,0.5],[0,0,0]];")
  expect(tsx).toContain("durationInFrames={60} fps={30} width={640} height={360}")
  // as the player's steadyStyle writes it (src/timeline/steady.test.ts pins the same): scale, then the shift in shares
  // of the frame, then the turn
  expect(tsx).toContain("transform: `scale(1.08) translate(${x * 100}%, ${y * 100}%) rotate(${deg}deg)`")
})
