// docs/check.feature: one check, run once after the render, one line a rule a file, our own text from the manifest.
import { expect, test } from "bun:test"
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { finding, type Level } from "raea/check"
import { renderAlone, renderFindings } from "../src/packs/render.ts"
import { checksOf, collapse, keptCheck } from "../src/run.ts"

const at = (s: number, says = "a caption under the app's buttons") => finding("floor", "error", says, "", { file: "a.mp4", seconds: [s, s + 1] })

test("CK2: one fault found at many moments is one line, distinct faults keep theirs", () => {
  const xs = collapse([at(1), at(4, "another phrase in the same zone"), at(9), finding("playable", "error", "no landscape composition"), finding("playable", "error", "over the 5120 KB cap")])
  expect(xs).toHaveLength(3)
  expect(xs[0].what).toContain("(and 2 more like it")
  expect(xs.filter((x) => x.source === "playable")).toHaveLength(2)
})

test("CK2: each clip edge that cuts a word keeps its own line, its own point to move to; the sound warnings are counted under the first (12-08, round 83)", () => {
  const cut = (s: number, w: string) => finding("sound", "error", `the start of the clip at ${s} s cuts “${w}” in two`, "", { file: "a.mp4", seconds: [s, s] })
  const quiet = (s: number) => finding("sound", "warn", `the end of the clip at ${s} s lands on sound 7 dB under the speech`, "", { file: "a.mp4", seconds: [s, s] })
  const xs = collapse([cut(1, "well?"), cut(4, "this"), cut(9, "Okay."), quiet(2), quiet(5), quiet(7)])
  expect(xs.map((x) => x.what)).toEqual(["the start of the clip at 1 s cuts “well?” in two (and 3 lesser)", "the start of the clip at 4 s cuts “this” in two", "the start of the clip at 9 s cuts “Okay.” in two"])
})

test("CK1: a kept check stands while it's no older than the file and its manifest", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-kept-"))
  const v = path.join(d, "a.mp4")
  writeFileSync(v, "x")
  writeFileSync(path.join(d, "a.check.json"), JSON.stringify({ v: 2, checks: ["words", "floor"], findings: [at(1)] }))
  utimesSync(v, new Date(1_000_000), new Date(1_000_000))
  expect(keptCheck(v)?.checks).toEqual(["words", "floor"])
  // one kept before findings had their one shape is stale, and checked again
  writeFileSync(path.join(d, "a.check.json"), JSON.stringify({ checks: ["words", "floor"], findings: [{ check: "floor", level: "error", says: "x" }] }))
  expect(keptCheck(v)).toBeNull()
  // re-rendered after it was checked: stale
  utimesSync(v, new Date(), new Date(Date.now() + 60_000))
  expect(keptCheck(v)).toBeNull()
})

test("CK2: the render's own findings, one line a kind; safe-area is measured on the video", () => {
  const said = renderFindings({ findings: [
    { check: "font-missing", level: "error", says: "Inter isn't installed" },
    { check: "font-missing", level: "error", says: "Inter Bold isn't installed" },
    { check: "safe-area", level: "warn", says: "text in the bottom zone" },
    { check: "clipping", level: "info", says: "fine" },
  ] })
  expect(said).toHaveLength(1)
  expect(said[0].what).toBe("font-missing: Inter isn't installed (and 1 more like it)")
  // a render on this raea writes the one shape, read the same
  const now = renderFindings({ findings: [finding("font-missing", "error", "Inter isn't installed", "raea render")] })
  expect(now.map((x) => [x.source, x.what])).toEqual([["font-missing", "font-missing: Inter isn't installed"]])
})

test("CK2b: with no floor pack to measure the app's buttons, the render's own safe-area line is kept (12-06)", () => {
  const m = { findings: [{ check: "safe-area", level: "warn", says: "SUNMELT sits in the app's UI zone at the right" }] }
  expect(renderFindings(m, false).map((x) => x.what)).toEqual(["safe-area: SUNMELT sits in the app's UI zone at the right"])
  // a title card's goal (rules) holds no floor pack, so its render pack keeps the line; a cut's holds both, and drops it
  const ids = (c: any) => checksOf(c, "render").filter((k) => k.id === "render" || k.id === "floor").map((k) => k.id)
  expect(ids({ kind: "rules", rules: [] })).toEqual(["render"])
  expect(checksOf({ kind: "rules", rules: [] } as any, "render").find((k) => k.id === "render")).toBe(renderAlone as any)
  expect(checksOf({ kind: "cut" } as any, "render").find((k) => k.id === "render")).not.toBe(renderAlone as any)
})

test("CK3: one line a rule a file across levels: the worst leads, the rest counted under it (12-05, run 5)", () => {
  const f = (level: Level, check: string, s: number, says: string) => finding(check, level, says, "raea", { goal: "g", file: "out/cuts/a.mp4", seconds: [s, s + 1] })
  const xs = collapse([f("warn", "place", 3.5, "text covers a person"), f("error", "place", 0, "text covers a dog"), f("warn", "frames", 4, "face cut by the bottom edge"), f("error", "frames", 3, "face cut by the right edge"), f("warn", "sound", 8.8, "a tight cut"), f("error", "sound", 14.1, "cuts a word")])
  expect(xs.map((x) => [x.source, x.severity])).toEqual([["place", "error"], ["frames", "error"], ["sound", "error"]])
  expect(xs[0].what).toBe("text covers a dog (and 1 lesser)")
})
