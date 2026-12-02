// The rule packs (MK29, ported from Rust's goal gate tests): run rules pass or say why, says rules need a fresh critic;
// any goal carries rules.
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { clefVerdict, lastVerdict, newest } from "../src/packs/goal.ts"
import { goalCheck } from "../src/run.ts"
import { project, put } from "./project.ts"

const goal = (rules: unknown[]) => ({ kind: "rules", aim: "tests pass", rules })
const VERDICT = "review/judge/rules.json"

test("a command passes or says why", async () => {
  const d = project(goal([{ id: "ok", run: "true" }, { id: "bad", run: "echo broke; exit 3" }]))
  const r = await goalCheck({ cwd: d })
  const run = r.findings.filter((x) => x.check === "run")
  expect(run).toHaveLength(1)
  expect(run[0].says).toContain("exits 3")
  expect(run[0].says).toContain("broke")
})

test("a command past its timeout fails", async () => {
  const d = project(goal([{ id: "slow", run: "sleep 5", timeout: 1 }]))
  const r = await goalCheck({ cwd: d })
  expect(r.findings.find((x) => x.check === "run")?.says).toContain("still running after 1 s")
})

test("words need a fresh critic", async () => {
  const d = project(goal([{ id: "friendly", says: "the reply is friendly" }]))
  put(d, "work.txt", "the work")
  const says = async () => (await goalCheck({ cwd: d })).findings.filter((x) => x.check === "says")
  expect((await says())[0].fix).toBe("raea goal judge")
  const later = Math.floor(Date.now() / 1000) + 5
  mkdirSync(path.join(d, "review/judge"), { recursive: true })
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: later, by: "claude", rules: { friendly: { pass: true, why: "it says hello warmly" } } }))
  expect(await says()).toEqual([])
  // the critic's own file (and raea's report) don't count as the work changing
  expect(newest(d)!).toBeLessThan(later * 1000)
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: 1, rules: { friendly: { pass: true, why: "" } } }))
  expect((await says())[0].says).toContain("changed after")
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: later, rules: { friendly: { pass: false, why: "it is curt" } } }))
  expect((await says())[0].says).toContain("it is curt")
})

test("file rules are deliverables", async () => {
  const d = project(goal([{ id: "export", file: "out/final.txt" }]))
  expect((await goalCheck({ cwd: d })).findings.map((x) => [x.check, x.says])).toEqual([["deliverables", "missing: out/final.txt"]])
  put(d, "out/final.txt", "done")
  expect((await goalCheck({ cwd: d })).passed).toBe(true)
})

test("the verdict is the last JSON with rules", () => {
  const t = 'the shape is {"rules": {"ID": ...}} so: {"x": 1} then {"rules": {"a": {"pass": true, "why": "seen"}}}'
  expect(lastVerdict(t)?.rules.a?.pass).toBe(true)
  expect(lastVerdict("no json here")).toBeNull()
})

test("a check runs only at its moments", async () => {
  const d = project(goal([{ id: "bad", run: "exit 1" }]))
  // run rules hold at done, not at an edit
  expect((await goalCheck({ cwd: d, at: "edit" })).checks).not.toContain("run")
  expect((await goalCheck({ cwd: d, at: "done" })).checks).toContain("run")
})

test("clef judges a rule on the file it names, else on every video made, and says when there's nothing to watch", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-goal-clef-"))
  mkdirSync(path.join(d, "out/cuts"), { recursive: true })
  for (const f of ["out/cuts/a_9x16.mp4", "out/cuts/b_9x16.mp4"]) writeFileSync(path.join(d, f), "x")
  const g = { name: "rules", rules: [{ id: "named", says: "In out/cuts/a_9x16.mp4, from 0 s to 3 s, the host is speaking" }, { id: "all", says: "No caption covers a face" }] } as never
  const asked: string[] = []
  const rules = clefVerdict(g, d, (_dir, file, says, from, to) => {
    asked.push(`${file} ${from ?? ""}-${to ?? ""} ${says.length}`)
    return says.map((q) => ({ choice: q.includes("caption") && file.includes("b_") ? "false" : "true", says: "said" }))
  })
  expect(asked.sort()).toEqual(["out/cuts/a_9x16.mp4 - 1", "out/cuts/a_9x16.mp4 0-3 1", "out/cuts/b_9x16.mp4 - 1"])
  expect(rules.named?.pass).toBe(true)
  expect(rules.all?.pass).toBe(false)
  expect(rules.all?.why).toBe("out/cuts/b_9x16.mp4: said")
  const empty = mkdtempSync(path.join(tmpdir(), "raea-goal-clef-"))
  expect(clefVerdict(g, empty, () => []).all?.why).toContain("names no file on disk")
})

test("a reading kept beside a file isn't the work changing", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-newest-"))
  mkdirSync(path.join(d, "out/cuts"), { recursive: true })
  const cut = path.join(d, "out/cuts/a_b_c_v1_9x16.mp4")
  writeFileSync(cut, "x")
  utimesSync(cut, 1000, 1000)
  for (const ext of ["words.json", "scene.json", "check.json", "floor.json", "montage.json"]) writeFileSync(path.join(d, `out/cuts/a_b_c_v1_9x16.${ext}`), "{}")
  expect(newest(d)).toBe(1_000_000)
  writeFileSync(path.join(d, "out/cuts/a_b_c_v1_9x16.render.json"), "{}")
  expect(newest(d)!).toBeGreaterThan(1_000_000)
})
