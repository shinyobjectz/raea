// A made video's floor report is kept beside it and measured again only for cause (packs/floor.ts)
import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { faultsOf, floorOf, type Measured } from "../src/packs/floor.ts"
import { keptOr } from "../src/packs/montage.ts"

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
  rmSync(d, { recursive: true, force: true })
})

test("montage findings are kept: measured again when the video is newer or its beats are others", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-montage-kept-"))
  const v = path.join(d, "a.mp4")
  writeFileSync(v, "x")
  let runs = 0
  const by = () => (runs++, [{ level: "warn" as const, kind: "pace" as const, at: 1, says: "long" }])
  keptOr(v, "a", by)
  expect(keptOr(v, "a", by)).toEqual([{ level: "warn", kind: "pace", at: 1, says: "long" }])
  expect(runs).toBe(1)
  keptOr(v, "b", by)
  expect(runs).toBe(2)
  utimesSync(v, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000))
  keptOr(v, "b", by)
  expect(runs).toBe(3)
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
