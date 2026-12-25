// raea's one finding, read by the Worker and the dashboard alike (board-simple/finding.js): the flat v1 an older raea
// on an agent VM writes and raea's v2 read as the same v2, with raea's own ids
import { expect, test } from "bun:test"
import { findingId, findingsOf } from "../finding.js"

const v1 = { check: "sound", level: "error", file: "out/cuts/a_9x16.mp4", goal: "cut", seconds: [19.5, 19.6], says: "the end of the clip cuts “you.” in two", fix: "move it to 86.70 s", by: "brief.ts" }
const v2 = { id: "sound#4cba1f", source: "sound", severity: "error", where: { file: "out/cuts/a_9x16.mp4", goal: "cut", frames: [585, 588], seconds: [19.5, 19.6], about: [] }, what: "the end of the clip cuts “you.” in two", fix: "move it to 86.70 s", evidence: { measure: null, by: "brief.ts" } }

test("a v1 finding and a v2 one read as the same finding", () => {
  const [a, b] = findingsOf([v1, v2])
  expect(b).toEqual(v2)
  expect(a).toEqual({ ...v2, id: a.id, where: { ...v2.where, frames: null } })
  // the check is the source: raea's ids are `${source}#hash` over the same bytes
  expect(a.id).toBe(findingId("sound", "out/cuts/a_9x16.mp4", [], v1.says))
  expect(a.id).toStartWith("sound#")
})

test("ids are raea-core-facts' own (finding.rs an_id_is_the_same_wherever_the_fault_moves_and_the_same_as_typescripts)", () => {
  expect(findingId("clips", null, [{ name: "rider", key: "scene.tsx:12:5" }, { name: "seat" }], "4 cm in")).toBe("clips#31e825")
  expect(findingId("loudness", "out/a.mp4", [], "too loud: −9 LUFS")).toBe("loudness#457cab")
  // a v2 finding with no id gets raea's
  expect(findingsOf([{ ...v2, id: "" }])[0].id).toBe(findingId("sound", "out/cuts/a_9x16.mp4", [], v2.what))
})

test("words map onto raea's three severities, a pass is left out, and anything else is said at once", () => {
  expect(findingsOf([{ ...v1, level: "warning" }, { ...v1, level: "info" }, { ...v2, severity: "warn" }]).map((f) => f.severity)).toEqual(["warn", "note", "warn"])
  expect(findingsOf([{ check: "expect.volume", level: "ok", says: "within" }])).toEqual([])
  expect(findingsOf(undefined)).toEqual([])
  expect(() => findingsOf([{ frames: [1, 2] }])).toThrow("not a raea finding")
  expect(() => findingsOf({ findings: [] })).toThrow("aren't a list")
})
