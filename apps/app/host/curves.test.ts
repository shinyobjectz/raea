import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { curveName, easeOf, readCurves, removeCurve, saveCurve } from "./curves.ts"

// A workspace's saved curves (raea docs/timeline.feature TL5c), as timeline/curves.json in its folder.

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "raea-curves-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("a workspace with no curves file has none", () => {
  expect(readCurves(dir)).toEqual({})
})

test("a curve saved by name is kept in timeline/curves.json, and saving the name again replaces it", () => {
  expect(saveCurve(dir, "  Snap  in ", [0.7, 0, 0.2, 1])).toEqual({ "Snap in": [0.7, 0, 0.2, 1] })
  saveCurve(dir, "Drift", "linear")
  expect(saveCurve(dir, "Snap in", [0.6, -0.2, 0.2, 1.3])).toEqual({ "Snap in": [0.6, -0.2, 0.2, 1.3], Drift: "linear" })
  expect(JSON.parse(readFileSync(path.join(dir, "timeline/curves.json"), "utf8"))).toEqual({ "Snap in": [0.6, -0.2, 0.2, 1.3], Drift: "linear" })
})

test("a curve is forgotten by name", () => {
  saveCurve(dir, "Snap", [0.7, 0, 0.2, 1])
  saveCurve(dir, "Drift", "hold")
  expect(removeCurve(dir, "Snap")).toEqual({ Drift: "hold" })
  expect(readCurves(dir)).toEqual({ Drift: "hold" })
})

test("what isn't a curve or a name is refused, and a hand-edited entry gone wrong is skipped", () => {
  expect(() => saveCurve(dir, "Back in time", [1.2, 0, 0.2, 1])).toThrow(/x1 and x2 from 0 to 1/)
  expect(() => saveCurve(dir, "  ", "linear")).toThrow(/1 to 32 characters/)
  expect(() => curveName("x".repeat(33))).toThrow(/1 to 32/)
  expect(easeOf([0.2, 0, 0.2])).toBeNull()
  expect(easeOf("bounce")).toBeNull()
  mkdirSync(path.join(dir, "timeline"), { recursive: true })
  writeFileSync(path.join(dir, "timeline/curves.json"), JSON.stringify({ Good: [0.4, 0, 0.6, 1], Bad: [2, 0, 0, 1], Worse: "spin" }))
  expect(readCurves(dir)).toEqual({ Good: [0.4, 0, 0.6, 1] })
})
