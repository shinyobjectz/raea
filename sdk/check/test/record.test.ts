// `raea check --json` against the project's record (run.ts marked()): each finding new or carried since the entry that
// first had it, and what the check before had that this one hasn't, fixed. The record source's side (which entry is set
// against which) is engine/runtime/check source.rs's a_second_check_says_what_is_new_carried_and_fixed
import { expect, test } from "bun:test"
import { type Finding, finding } from "raea/check"
import { type Kept, marked, type Report, text } from "../src/run.ts"

const at = (source: string, about: string): Finding => ({ ...finding(source, "error", `${about} is wrong`), where: { file: "out/a.mp4", goal: null, frames: null, seconds: null, about: [{ name: about }] } })

test("each finding is new or carried since when, and what the check before had is fixed", () => {
  const [clip, loud, dark] = [at("floor.clipped", "Hook"), at("floor.loudness", "mix"), at("floor.blotching", "Shot 2")]
  const r: Report = { object: "goal.check", at: "done", goals: [], root: "/p", when: 0, passed: false, errors: 2, warnings: 0, files: ["out/a.mp4"], checks: ["floor"], findings: [clip, loud], fixed: [], waits: [], broke: [], plan: [], asks: [] }
  const kept: Kept[] = [{ id: "b", of: "out/a.mp4", against: "a", status: { [clip.id]: { status: "carried", since: "a" }, [loud.id]: { status: "new", since: null } }, fixed: [dark] }]
  const m = marked(r, kept)
  expect(m.findings.map((x) => [x.source, x.status, x.since])).toEqual([["floor.clipped", "carried", "a"], ["floor.loudness", "new", null]])
  expect(m.fixed.map((x) => x.source)).toEqual(["floor.blotching"])
  expect(text(m)).toContain("Hook is wrong (carried since a)")
  expect(text(m)).toContain("FIXED floor.blotching out/a.mp4  Shot 2 is wrong")
  // --open: only what stands; --about: one part's
  expect(marked(r, kept, { open: true }).fixed).toEqual([])
  expect(marked(r, kept, { about: "mix" }).findings.map((x) => x.source)).toEqual(["floor.loudness"])
})
