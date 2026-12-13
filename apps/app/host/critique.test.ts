import { mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { critique, keptCheck, measure } from "./critique"
import { nextName } from "./make"
import { passes } from "../src/model/rules"
import type { TestItem } from "../src/model/types"

describe("ranks", () => {
  it("holds a gate on P0 and P1, and lets P2 and P3 through to polish", () => {
    const t = (checks: TestItem["checks"]) => ({ checks }) as TestItem
    expect(passes(t([{ id: "a", name: "", pass: false, rank: "P1" }]))).toBe(false)
    expect(passes(t([{ id: "a", name: "", pass: false, rank: "P2" }, { id: "b", name: "", pass: true }]))).toBe(true)
    expect(passes(t([{ id: "a", name: "", pass: false }]))).toBe(false)
  })
})

it("names each version as a new file", () => {
  expect(nextName("/f/film4.tsx")).toBe("/f/film4-v2.tsx")
  expect(nextName("/f/film4-v2.tsx")).toBe("/f/film4-v3.tsx")
})

// the critique reads the check raea kept as the export rendered, and never checks it again (12-05, the one-check goal)
describe("a critique's measures", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "critique-test-"))
  const video = path.join(dir, "cut_v1_9x16.mp4")
  writeFileSync(video, "x")
  const kept = { object: "goal.check.file", at: "render", file: "out/cut_v1_9x16.mp4", passed: false, checks: ["frames", "place", "floor"], findings: [{ check: "place", level: "error", seconds: [1, 2], says: "“hi” covers a face", fix: null }] }

  // the same check as a raea with findings v2 keeps it (raea engine/core/facts finding.rs)
  const v2 = { ...kept, v: 2, findings: [{ id: "place#3f0a11", source: "place", severity: "error", where: { file: "out/cut_v1_9x16.mp4", goal: null, frames: [30, 60], seconds: [1, 2], about: [{ name: "hi" }] }, what: "“hi” covers a face", fix: null, evidence: { measure: null, by: "brief.ts" } }] }

  it("are the render's kept check, v1 or v2, with the checks that held nothing passed", async () => {
    for (const k of [kept, v2]) {
      writeFileSync(video.replace(".mp4", ".check.json"), JSON.stringify(k))
      const m = keptCheck(video)
      expect(m?.findings.map((f) => [f.source, f.severity, f.where.seconds, f.what, f.fix])).toEqual([["place", "error", [1, 2], "“hi” covers a face", null]])
      expect(m?.passed).toEqual(["frames", "floor"])
      const c = await critique({ project: dir, brief: "", title: "cut", video })
      expect(c.findings.map((f) => [f.id, f.name, f.rank, f.at, f.pass])).toEqual([["m-place-0", "“hi” covers a face", "P1", 1, false], ["m-ok-0", "frames", undefined, undefined, true], ["m-ok-1", "floor", undefined, undefined, true]])
    }
    // measure never runs raea when a kept check is there (RAEA_BIN points nowhere)
    process.env.RAEA_BIN = path.join(dir, "no-raea")
    expect((await measure(video)).findings.length).toBe(1)
  })

  it("aren't a check older than the export: that's another render's", () => {
    const old = new Date(Date.now() - 60_000)
    utimesSync(video.replace(".mp4", ".check.json"), old, old)
    expect(keptCheck(video)).toBeNull()
  })
})
