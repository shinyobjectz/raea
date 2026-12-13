import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { matte, matteName, MOST_MATTED, runsOf, strokesOf, WIDTH } from "./matte.ts"

// A clip's auto cutout (raea docs/timeline.feature TL7l): its frames read and matted once, kept with an index.

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-matte-"))
  mkdirSync(path.join(dir, "media"))
  writeFileSync(path.join(dir, "media", "take.mp4"), "a film")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const dirOf = async (w: string, p: string) => (w === "Raea" && p === "p1" ? dir : null)
const url = "/host/asset?workspace=Raea&project=p1&path=media/take.mp4"
const film = (duration: number, fps = 30) => async () => ({ duration, video: { width: 1280, height: 720, fps } })

function fakes() {
  const read: { at: number; width: number }[] = [], runs: string[][] = []
  return {
    read,
    runs,
    still: async (_f: string, at: number, width: number, out: string) => (read.push({ at, width }), writeFileSync(out, "frame")),
    vision: async (kind: string, job: string) => {
      const j = JSON.parse(readFileSync(job, "utf8")) as { kind: string; frames: [string, string][] }
      expect(j.kind).toBe(kind)
      runs.push(j.frames.map(([, to]) => path.basename(to)))
      for (const [from, to] of j.frames) {
        expect(existsSync(from)).toBe(true)
        writeFileSync(to, `matte of ${path.basename(from)}`)
      }
      return j.frames.length
    },
  }
}

test("each frame the clip shows is matted once, kept with an index the player reads", async () => {
  const f = fakes()
  // a second from 2 s in, at 30 fps: frames 60 to 89
  const got = await matte({ workspace: "Raea", project: "p1", url, from: 2, to: 3, kind: "person" }, "/none", { dirOf, probe: film(10), ...f })
  expect(got.path).toMatch(/^media\/matte\/take-person-[0-9a-f]{10}\/index\.json$/)
  expect([got.frames, got.read]).toEqual([30, 30])
  expect(f.read.length).toBe(30)
  expect(f.read.every((r) => r.width === WIDTH)).toBe(true)
  expect(f.read[0].at).toBeCloseTo(60.5 / 30, 6)
  const index = JSON.parse(readFileSync(path.join(dir, got.path), "utf8"))
  expect(index).toEqual({ kind: "person", fps: 30, from: 60, every: 1, count: 30, dir: path.dirname(got.path) })
  expect(readFileSync(path.join(dir, index.dir, matteName(29)), "utf8")).toBe("matte of f29.png")
  // again: the kept ones, nothing read
  expect(await matte({ workspace: "Raea", project: "p1", url, from: 2, to: 3, kind: "person" }, "/none", { dirOf, probe: film(10), ...f })).toEqual(got)
  expect(f.read.length).toBe(30)
  // the subject is another set
  expect((await matte({ workspace: "Raea", project: "p1", url, from: 2, to: 3, kind: "subject" }, "/none", { dirOf, probe: film(10), ...f })).path).toMatch(/take-subject-/)
})

test("a composition's footage is matted whole into its media folder's matte/, as its <Video>'s matte prop takes it (TL7l)", async () => {
  mkdirSync(path.join(dir, "films", "media", "clips"), { recursive: true })
  const tsx = path.join(dir, "films", "spot.tsx")
  writeFileSync(tsx, "export default null")
  writeFileSync(path.join(dir, "films", "media", "clips", "take.mp4"), "a take")
  const f = fakes()
  // (a from and to are left out: its <Video> may be trimmed again, and wears the matte of whatever it shows)
  const got = await matte({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", from: 1, to: 1.5, kind: "person" }, "/none", { dirOf, probe: film(2), ...f })
  expect(got.path).toMatch(/^matte\/take-person-[0-9a-f]{10}\/index\.json$/)
  expect(got.matte).toEqual({ dir: path.dirname(got.path), fps: 30, every: 1, count: 60 })
  expect(f.read[0].at).toBeCloseTo(0.5 / 30, 6)
  expect(readFileSync(path.join(dir, "films", "media", got.matte!.dir, matteName(59)), "utf8")).toBe("matte of f59.png")
  expect(existsSync(path.join(dir, "media", "matte"))).toBe(false)
  // again: the kept ones, the same matte prop
  expect(await matte({ workspace: "Raea", project: "p1", tsx, file: "clips/take.mp4", kind: "person" }, "/none", { dirOf, probe: film(2), ...f })).toEqual(got)
  expect(f.read.length).toBe(60)
  // a film's clip has no matte prop to wear
  expect(await matte({ workspace: "Raea", project: "p1", url, kind: "person" }, "/none", { dirOf, probe: film(1), ...fakes() })).not.toHaveProperty("matte")
  await expect(matte({ workspace: "Raea", project: "p1", tsx, file: "../../media/take.mp4", kind: "person" }, "/none", { dirOf, probe: film(2), ...fakes() })).rejects.toThrow(/isn't a picture on this Mac/)
})

test("a long clip is matted every few frames, in runs of Vision", async () => {
  const f = fakes()
  const got = await matte({ workspace: "Raea", project: "p1", url, kind: "person" }, "/none", { dirOf, probe: film(70), ...f })
  // 2100 frames: every third, 700 mattes, in runs of at most 120
  expect(got.frames).toBe(2100)
  expect(got.read).toBe(Math.ceil(2100 / Math.ceil(2100 / MOST_MATTED)))
  expect(f.runs.every((r) => r.length <= 120)).toBe(true)
  expect(f.runs.flat().length).toBe(got.read)
  expect(JSON.parse(readFileSync(path.join(dir, got.path), "utf8")).every).toBe(3)
})

test("what can't be done is said, and no index is left", async () => {
  const f = fakes()
  const ask = { workspace: "Raea", project: "p1", url, kind: "person" }
  await expect(matte({ ...ask, kind: "cat" }, "/none", { dirOf, probe: film(1), ...f })).rejects.toThrow(/isn't one/)
  await expect(matte(ask, "/none", { dirOf, probe: async () => ({ duration: 3 }), ...f })).rejects.toThrow(/no moving picture/)
  await expect(matte(ask, "/none", { dirOf, probe: film(1), still: f.still, vision: async () => 3 })).rejects.toThrow(/matted 3 of 30/)
  expect(existsSync(path.join(dir, "media", "matte"))).toBe(true)
  const sets = (await import("node:fs")).readdirSync(path.join(dir, "media", "matte"))
  expect(sets.some((s) => existsSync(path.join(dir, "media", "matte", s, "index.json")))).toBe(false)
})

// A brushed cutout (TL7m, CapCut's Custom cutout): matted from the frame brushed on outwards.

test("the runs go from the frame brushed on to the end, then back to the start, each following the matte beside it", () => {
  expect(runsOf(5)).toEqual([{ ids: [0, 1, 2, 3, 4] }])
  expect(runsOf(5, 2)).toEqual([{ ids: [2, 3, 4], brushed: true }, { ids: [1, 0], follow: 2 }])
  expect(runsOf(3, 0)).toEqual([{ ids: [0, 1, 2], brushed: true }])
  const long = runsOf(300, 150)
  expect(long.map((r) => [r.ids[0], r.ids.length, r.follow, r.brushed])).toEqual([
    [150, 120, undefined, true],
    [270, 30, 269, undefined],
    [149, 120, 150, undefined],
    [29, 30, 30, undefined],
  ])
  expect(long.flatMap((r) => r.ids).sort((a, b) => a - b)).toEqual(Array.from({ length: 300 }, (_, i) => i))
})

test("strokes are checked: their width and points on the picture, and something kept", () => {
  expect(strokesOf([{ size: 0.031234, points: [[0.123456, 0.5]] }, { erase: true, size: 0.1, points: [[0.2, 0.2], [0.3, 0.3]] }])).toEqual([
    { size: 0.0312, points: [[0.1235, 0.5]] },
    { erase: true, size: 0.1, points: [[0.2, 0.2], [0.3, 0.3]] },
  ])
  expect(() => strokesOf([])).toThrow(/up to 64/)
  expect(() => strokesOf([{ size: 0.1, points: [] }])).toThrow(/width and up to 400/)
  expect(() => strokesOf([{ size: 0.9, points: [[0.5, 0.5]] }])).toThrow(/width/)
  expect(() => strokesOf([{ size: 0.1, points: [[0.5, 9]] }])).toThrow(/on the picture/)
  expect(() => strokesOf([{ erase: true, size: 0.1, points: [[0.5, 0.5]] }])).toThrow(/what to keep/)
})

test("a brushed cutout is matted from the second brushed on, its strokes given to the first run; strokes again are another set", async () => {
  const f = fakes()
  const seeds: unknown[] = []
  const vision = async (kind: string, job: string) => {
    const j = JSON.parse(readFileSync(job, "utf8")) as { strokes?: unknown; follow?: string }
    seeds.push(j.strokes ? "strokes" : j.follow ? path.basename(j.follow) : "none")
    return f.vision(kind, job)
  }
  const strokes = [{ size: 0.03, points: [[0.4, 0.5], [0.45, 0.55]] }]
  // a second from 2 s: brushed at 2.5 s, frame 75, matte 15
  const ask = { workspace: "Raea", project: "p1", url, from: 2, to: 3, kind: "brushed", at: 2.5, strokes }
  const got = await matte(ask, "/none", { dirOf, probe: film(10), still: f.still, vision })
  expect(got.path).toMatch(/^media\/matte\/take-brushed-[0-9a-f]{10}\/index\.json$/)
  expect(f.runs.map((r) => [r[0], r.length])).toEqual([[matteName(15), 15], [matteName(14), 15]])
  expect(seeds).toEqual(["strokes", matteName(15)])
  const other = await matte({ ...ask, strokes: [{ size: 0.05, points: [[0.4, 0.5]] }] }, "/none", { dirOf, probe: film(10), still: f.still, vision })
  expect(other.path).not.toBe(got.path)
  await expect(matte({ ...ask, strokes: undefined }, "/none", { dirOf, probe: film(10), ...f })).rejects.toThrow(/up to 64 strokes/)
})
