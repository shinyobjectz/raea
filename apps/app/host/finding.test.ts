// raea's one finding as the host reads it (finding.ts): the flat v1 a raea from before writes and raea's v2 read as the
// same v2, with raea's own ids
import { expect, test } from "vitest"
import { findingId, findingsOf, reportFindings } from "./finding"

const v1 = { check: "clips", level: "error", about: [{ name: "rider", key: "scene.tsx:12:5" }, { name: "seat" }], frames: [120, 140], says: "the rider is 4 cm into the seat", measure: { name: "depth", value: 0.04, unit: "m", limit: 0.005 }, fix: "raise the rider 4 cm", by: "raea render" }
const v2 = { id: "clips#31e825", source: "clips", severity: "error", where: { file: null, goal: null, frames: [120, 140], seconds: null, about: v1.about }, what: v1.says, fix: v1.fix, evidence: { measure: v1.measure, by: "raea render" } }

test("a v1 finding and its v2 twin read as the same finding, with raea-core-facts' id", () => {
  expect(findingsOf([v1, v2])).toEqual([v2, v2])
  // finding.rs an_id_is_the_same_wherever_the_fault_moves_and_the_same_as_typescripts
  expect(findingId("loudness", "out/a.mp4", [], "too loud: −9 LUFS")).toBe("loudness#457cab")
  expect(findingsOf([{ ...v2, id: "" }])[0].id).toBe("clips#31e825")
})

test("words map onto raea's three severities, a pass is left out, and anything else is said at once", () => {
  expect(findingsOf([{ ...v1, level: "warning" }, { ...v1, level: "info" }, { ...v2, severity: "warn" }]).map((f) => f.severity)).toEqual(["warn", "note", "warn"])
  expect(findingsOf([{ check: "expect.volume", level: "ok", says: "within" }])).toEqual([])
  expect(findingsOf(undefined)).toEqual([])
  expect(() => findingsOf([{ frames: [1, 2] }])).toThrow("not a raea finding")
  expect(() => findingsOf({})).toThrow("aren't a list")
})

// the report `raea check EDIT.tsx --only scene.contact,scene.stage --json` prints (raea sdk/check run.ts Report, as
// record.test.ts writes one whole; the finding as scene.test.ts's scene source gives it, marked against the record)
const floats = { id: "scene.contact.floats#a1b2c3", source: "scene.contact.floats", severity: "error", where: { file: "edit.tsx", goal: null, frames: [12, 13], seconds: null, about: [{ name: "cup", key: "edit.tsx:14:7" }] }, what: "cup floats 40 mm above table (its nearest point at 0.0, 0.8, 0.0): lower it -0.0400 m", fix: null, evidence: { measure: null, by: "raea check" } }
const report = { object: "goal.check", at: "done", goals: [{ name: "floor", kind: "floor", step: null, after: [], passed: true, errors: 0, warnings: 0, checks: [], files: [] }], root: "/p", when: 0, passed: false, errors: 1, warnings: 0, files: ["edit.tsx"], checks: ["scene"], findings: [{ ...floats, status: "new", since: null }], fixed: [], waits: [], broke: [], plan: [], asks: [] }

test("raea check's report gives its findings; a broken check and anything that isn't the report are said", () => {
  expect(reportFindings(report)).toEqual([floats])
  expect(reportFindings({ ...report, findings: [] })).toEqual([])
  expect(() => reportFindings({ ...report, broke: [{ check: "scene", file: "edit.tsx", says: "the scene source broke" }] })).toThrow("scene: the scene source broke")
  // the {frame, findings} the retired scene verb printed, and a refusal's text
  expect(() => reportFindings({ frame: 0, findings: [] })).toThrow("not raea check's report")
  expect(() => reportFindings("that verb is gone")).toThrow("not raea check's report")
})
