// A made video's floor report is kept beside it and measured again only for cause (packs/floor.ts)
import { describe, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { decode } from "../src/media.ts"
import { blacks, dropped, faultsOf, floorOf, measure, type Measured } from "../src/packs/floor.ts"
import { spawnSync } from "node:child_process"

test("a floor report is kept: measured once, again when the video is newer, and always while it holds an error", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-floor-kept-"))
  const v = path.join(d, "a.mp4")
  writeFileSync(v, "x")
  let runs = 0
  let out: Measured[] = [{ level: "warn", says: "quiet" }]
  const by = () => (runs++, out)
  expect(floorOf(v, undefined, d, by)).toEqual(out)
  expect(floorOf(v, undefined, d, by)).toEqual(out)
  expect(runs).toBe(1)
  // the video made again
  const later = new Date(Date.now() + 60_000)
  utimesSync(v, later, later)
  floorOf(v, undefined, d, by)
  expect(runs).toBe(2)
  utimesSync(path.join(d, "a.floor.json"), new Date(Date.now() + 120_000), new Date(Date.now() + 120_000))
  floorOf(v, undefined, d, by)
  expect(runs).toBe(2)
  // an error isn't kept as an answer
  utimesSync(v, new Date(Date.now() + 180_000), new Date(Date.now() + 180_000))
  out = [{ level: "error", says: "a placeholder brand kit" }]
  floorOf(v, undefined, d, by)
  utimesSync(path.join(d, "a.floor.json"), new Date(Date.now() + 240_000), new Date(Date.now() + 240_000))
  floorOf(v, undefined, d, by)
  expect(runs).toBe(4)
  // the video's own error (blotching) stands until the video changes; the brand kit's is measured again (12-08)
  utimesSync(v, new Date(Date.now() + 300_000), new Date(Date.now() + 300_000))
  out = [{ level: "error", check: "blotching", says: "blocky patches in dark areas" }]
  floorOf(v, undefined, d, by)
  utimesSync(path.join(d, "a.floor.json"), new Date(Date.now() + 360_000), new Date(Date.now() + 360_000))
  expect(floorOf(v, undefined, d, by)).toEqual(out)
  expect(runs).toBe(5)
  utimesSync(v, new Date(Date.now() + 420_000), new Date(Date.now() + 420_000))
  out = [{ level: "error", check: "brand", says: "styled from a placeholder kit" }]
  floorOf(v, undefined, d, by)
  utimesSync(path.join(d, "a.floor.json"), new Date(Date.now() + 480_000), new Date(Date.now() + 480_000))
  floorOf(v, undefined, d, by)
  expect(runs).toBe(7)
  rmSync(d, { recursive: true, force: true })
})

test("blocky darks are an error only when the encode added them; untraced, a warning; the picture's own, nothing (12-04)", () => {
  const xs: Measured[] = [
    { level: "error", says: "blocky patches in dark areas in 1 of 1 sampled frames (worst 6% of dark blocks stepping): the encode starved the near-blacks, or the footage holds them; render with --quality master" },
    { level: "error", says: "blocky patches in dark areas in 2 of 9 sampled frames (worst 5% of dark blocks stepping); whether the encode made them or the picture holds them couldn't be told (no composition)" },
    { level: "note", says: "blocky patches in dark areas in 3 of 9 sampled frames (worst 4%): the picture's own, there as the composition draws them" },
    { level: "error", says: "the encode added blocky patches in dark areas: 4 of 9 samples are blotchier than the composition draws them unencoded" },
  ]
  expect(faultsOf(xs).map((x) => x.level)).toEqual(["warn", "warn", "error"])
})

test("text at the right edge above the app's buttons isn't in its UI zone; below them it is (12-05)", () => {
  const at = (y: number, more = "") => ({ level: "error" as const, says: `“THE BODY SHOP” sits in the app's UI zone at the right (keep 140 px clear): its box 134,${y} 812x112 in 1080x1920${more}` })
  expect(faultsOf([at(682)])).toEqual([])
  expect(faultsOf([at(1290)])).toEqual([at(1290)])
  expect(faultsOf([at(682, " (and 1 more like it)")])[0].level).toBe("warn")
  const top = { level: "error" as const, says: "“Hook” sits in the app's UI zone at the top (keep 220 px clear): its letters 86,150 908x196 in 1080x1920" }
  expect(faultsOf([top])).toEqual([top])
})

test("where a cut's brand kit came from is a warning for the person, never an error in the cut (12-05, run 39 Body Shop)", () => {
  const kit = { level: "error" as const, says: "styled from a placeholder kit: raea brand's fetch of acme.test was thin (55 of the 95 variables its colours and faces use are set by script, not in its CSS)" }
  expect(faultsOf([kit])).toEqual([{ ...kit, level: "warn" }])
})

test("black picture where the edit shows clips and text is dropped drawing, an error; a cut to black is not (12-07)", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-floor-black-"))
  try {
    // 1 s of picture, 1.5 s of black, 1 s of picture, then 1 s of black the edit means (nothing shown)
    const v = path.join(d, "b.mp4")
    const lit = "testsrc=size=64x64:rate=30:d=1"
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", lit, "-f", "lavfi", "-i", "color=c=black:s=64x64:r=30:d=1.5", "-f", "lavfi", "-i", lit, "-f", "lavfi", "-i", "color=c=black:s=64x64:r=30:d=1",
      "-filter_complex", "[0][1][2][3]concat=n=4:v=1:a=0", "-c:v", "libx264", "-pix_fmt", "yuv420p", v])
    expect(r.status).toBe(0)
    const found = blacks(v)
    expect(found.length).toBe(2)
    const frames = Array.from({ length: 135 }, (_, frame) => ({ frame, videos: frame < 105 ? [{ opacity: 1 }] : [], text: [] }))
    const out = dropped(found, { fps: 30, frames })
    expect(out.map((x) => x.level)).toEqual(["error"])
    expect(out[0].says).toMatch(/black from 1\.0\d s to 2\.5\d s, where the edit shows its clips and text/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

// 12-07: a floor that refused (a farm run's 24 frames: "flashing can't be screened") fell back to `raea check`, the goal
// check, whose floor pack measured again, nesting `raea check` in `raea check` until the container's time ran out
describe("a floor that refuses is answered, never measured again", () => {
  const said = (stderr: string, calls: string[]) =>
    ((_bin: string, args: readonly string[]) => (calls.push(args[0]), { stdout: "", stderr, status: 2 })) as never

  test("REFUSED is a note, and `raea check` isn't run", () => {
    const calls: string[] = []
    const got = measure(["/tmp/run-00600.mp4"], "/tmp", said("REFUSED  /tmp/run-00600.mp4: flashing can't be screened, FFmpeg decoded 24 frames", calls))
    expect(calls).toEqual(["floor"])
    expect(got).toHaveLength(1)
    expect(got[0].level).toBe("note")
    expect(got[0].says).toContain("flashing can't be screened")
  })

  test("inside a measure, a floor that wrote nothing doesn't fall back to `raea check`", () => {
    const calls: string[] = []
    process.env.RAEA_FLOOR_MEASURING = "1"
    try {
      expect(() => measure(["/tmp/a.mp4"], "/tmp", said("", calls))).toThrow("wrote no report")
    } finally {
      delete process.env.RAEA_FLOOR_MEASURING
    }
    expect(calls).toEqual(["floor"])
  })

  test("a raea without `floor` still measures with `raea check`, once", () => {
    const calls: string[] = []
    expect(() => measure(["/tmp/a.mp4"], "/tmp", said("unknown command floor", calls))).toThrow("wrote no report")
    expect(calls).toEqual(["floor", "check"])
  })
})

test("a dead stop too quiet to hear isn't a fault; one that's heard still is (12-07, round 54's Elfster)", () => {
  const stop = (db: number): Measured => ({ level: "error", frames: [10, 10], says: `the highs: a steady sound at ${db} dBFS stops dead in 10 ms: its source ran out (make it as long as its Sequence), or a Sequence cut it with no fadeOut or one too short to hear (fade a bed out over 100 ms or more)` })
  expect(faultsOf([stop(-73)])).toEqual([])
  expect(faultsOf([stop(-38)]).length).toBe(1)
})

test("text in the UI zone by a box the size of the whole frame is a warning: its letters weren't measured (12-07, round 55)", () => {
  const zone = (box: string): Measured => ({ level: "error", frames: [10, 10], says: `“Acme Lemonade acmelemonade.com” sits in the app's UI zone at the top (keep 220 px clear): its ${box} in 1080x1920` })
  expect(faultsOf([zone("box 0,0 1080x1920")]).map((x) => x.level)).toEqual(["warn"])
  expect(faultsOf([zone("letters 86,40 907x202")]).map((x) => x.level)).toEqual(["error"])
})

test("one decode gives both the black stretches and the scene reader's stills, and is read once a process (12-08)", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-floor-decode-"))
  try {
    // 1 s of picture, 1.5 s of black, 1 s of picture: one stretch, and 7 stills at 2 a second
    const v = path.join(d, "c.mp4")
    const lit = "testsrc=size=64x96:rate=30:d=1"
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", lit, "-f", "lavfi", "-i", "color=c=black:s=64x96:r=30:d=1.5", "-f", "lavfi", "-i", lit,
      "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0", "-c:v", "libx264", "-pix_fmt", "yuv420p", v])
    expect(r.status).toBe(0)
    const both = decode(v, true)
    expect(both.blacks.length).toBe(1)
    expect(both.blacks[0][0]).toBeCloseTo(1, 1)
    expect(both.blacks[0][1]).toBeCloseTo(2.5, 1)
    expect(readdirSync(both.dir!).filter((n) => n.endsWith(".jpg")).length).toBe(7)
    // floor.ts's question, asked after: the same decode, not another
    expect(decode(v, false)).toBe(both)
    rmSync(both.dir!, { recursive: true, force: true })
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
