// docs/check.feature: one check, run once after the render, one line a rule a file, our own text from the manifest.
import { expect, test } from "bun:test"
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { renderFindings } from "../src/packs/render.ts"
import { collapse, keptCheck } from "../src/run.ts"

const at = (s: number, says = "a caption under the app's buttons") => ({ goal: null, check: "floor", file: "a.mp4", level: "error" as const, says, seconds: [s, s + 1] as [number, number] })

test("CK2: one fault found at many moments is one line, distinct faults keep theirs", () => {
  const xs = collapse([at(1), at(4, "another phrase in the same zone"), at(9), { goal: null, check: "playable", file: null, level: "error", says: "no landscape composition", seconds: null }, { goal: null, check: "playable", file: null, level: "error", says: "over the 5120 KB cap", seconds: null }] as never)
  expect(xs).toHaveLength(3)
  expect(xs[0].says).toContain("(and 2 more like it")
  expect(xs.filter((x) => x.check === "playable")).toHaveLength(2)
})

test("CK1: a kept check stands while it's no older than the file and its manifest", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-kept-"))
  const v = path.join(d, "a.mp4")
  writeFileSync(v, "x")
  writeFileSync(path.join(d, "a.check.json"), JSON.stringify({ checks: ["words", "floor"], findings: [at(1)] }))
  utimesSync(v, new Date(1_000_000), new Date(1_000_000))
  expect(keptCheck(v)?.checks).toEqual(["words", "floor"])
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
  expect(said[0].says).toBe("font-missing: Inter isn't installed (and 1 more like it)")
})
