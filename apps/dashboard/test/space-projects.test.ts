import { expect, test } from "bun:test"
import { approve, arrange, contents, standing, testOf, varies } from "../matrix-model.js"
import { find, sorted } from "../project-list.js"

const files = (names: string[]) => names.map((name) => ({ name, src: "/f/b/" + name }))
const cross = files([1, 2, 3].flatMap((h) => ["dogroast", "vetbill"].map((b, i) => `client_hook${h}_${["host", "beagle", "vet"][h - 1]}_body${i + 1}_${b}_v1_9x16.mp4`)))
const store = () => {
  const notes: any[] = []
  return { notes, add: (file: any, t: any, text: string, x = {}) => notes.push({ id: String(notes.length), file, t, text, ...x }),
    set: (id: string, x: any) => Object.assign(notes.find((n) => n.id === id), x), remove: (id: string) => notes.splice(notes.findIndex((n) => n.id === id), 1) }
}

test("cuts that cross two things in their names are a test, told by those things", () => {
  const t = testOf(cross)!
  expect(contents(t)).toBe("6 cuts from 3 hooks and 2 bodies")
  expect(t.axes[0].values.map((v: any) => [v.name, v.about])).toEqual([["Hook 1", "Host"], ["Hook 2", "Beagle"], ["Hook 3", "Vet"]])
  const grid = arrange(t, t)
  expect([grid.cols.length, grid.rows.length]).toEqual([3, 2])
  expect(grid.cells.flat().every((c: any[]) => c.length === 1)).toBe(true)
})
test("versions and sizes of a cut stay one square", () => {
  const t = testOf(files(cross.flatMap((f) => [f.name, f.name.replace("v1", "v2"), f.name.replace("v1_9x16", "v2_1x1")])))!
  expect(t.items).toHaveLength(6)
  expect(t.items[0].file.name).toContain("v2")
})
test("cuts that don't cross anything are no test", () => {
  expect(testOf(files(["a_v1_9x16.mp4", "a_v2_16x9.mp4", "b_v1_9x16.mp4"]))).toBeNull()
  expect(testOf(files(["c_hooka_v1.mp4", "c_hookb_v1.mp4", "c_hookc_v1.mp4", "c_hookd_v1.mp4"]))).toBeNull()
  expect(testOf(files([1, 2, 3, 4].map((n) => `c_angle${n}_hook${n}_v1.mp4`)))).toBeNull()
  expect(testOf(files(["File 1", "File 2", "File 3", "File 4", "File 5"]))).toBeNull()
})
test("a gap stays a gap, and a cut without a value says so", () => {
  const t = testOf(files(["c_angle1_hooka.mp4", "c_angle1_hookb.mp4", "c_angle2_hooka.mp4", "c_mashup_hookb.mp4"]))!
  const grid = arrange(t, t)
  expect(grid.cells.flat().filter((c: any[]) => !c.length)).toHaveLength(2)
  expect(t.axes.flatMap((a: any) => a.values.map((v: any) => v.name))).toContain("No angle")
})
test("the campaign workflow's names read as concept, setting, length and outcome", () => {
  expect(Object.fromEntries(Object.entries(varies(["D2", "03", "SummerRain", "H50", "Win"])).map(([k, v]: any) => [k, v.name])))
    .toEqual({ Concept: "Concept 2", Setting: "Summer Rain", Length: "50 s", Outcome: "Win" })
})
test("turning every group off leaves the statuses", () => {
  const t = testOf(cross)!, s = store()
  approve(t, s, [t.items[0].id], true)
  const status = standing({ status: "needs_you" }, s), grid = arrange(t, { on: [], hide: {} }, status)
  expect(grid.rows.map((r: any) => r.Status)).toEqual(["review", "approved"])
  expect(grid.cells.map(([c]: any[]) => c.length)).toEqual([5, 1])
})
test("approvals are one line of the unsent feedback, and a comment on a column marks its cuts", () => {
  const t = testOf(cross)!, s = store(), p = { status: "needs_you" }
  approve(t, s, t.items.map((i: any) => i.id), true)
  expect(s.notes).toHaveLength(1)
  expect(s.notes[0]).toMatchObject({ kind: "note", place: "Approved", text: "All 6 cuts" })
  approve(t, s, t.items.slice(1).map((i: any) => i.id), false)
  expect(s.notes[0].text).toBe(t.items[0].file.name)
  s.add(null, null, "Shorter", { cuts: [t.items[1].id] })
  expect(t.items.map(standing(p, s)).slice(0, 3)).toEqual(["approved", "changing", "review"])
  approve(t, s, [t.items[0].id], false)
  expect(s.notes).toHaveLength(1)
})
test("search looks inside a project and names the cuts it found", () => {
  const t = testOf(cross)!
  const list = [{ id: "a", title: "One", reports: [{ summary: "The beagle holds too long" }] }, { id: "b", title: "Two", reports: [{ names: cross.map((f) => f.name) }] }]
  const more = (p: any) => (p.id === "b" ? { test: t } : {})
  expect([...find(list, "beagle long", more).keys()]).toEqual(["a"])
  expect(find(list, "beagle holds", more).get("a").line).toContain("beagle holds")
  for (const said of ["hook 2 dogroast", "hook2 dogroast"]) expect(find(list, said, more).get("b").cuts.map((c: any) => c.name)).toEqual(["Hook 2 · Body 1"])
  expect(find(list, "nothing like it", more).size).toBe(0)
  expect(find(list, "hook 1 body 2", more).get("b").cuts.map((c: any) => c.name)).toEqual(["Hook 1 · Body 2"])
})
test("the list puts what waits on you first, or sorts as asked", () => {
  const list = [{ id: "d", title: "B2", status: "done", updated_at: 9 }, { id: "w", title: "B10", status: "working", updated_at: 5 }, { id: "y", title: "A", status: "needs_you", updated_at: 1 }]
  const ids = (by: string) => sorted(list, by).map((p: any) => p.id)
  expect([ids("Status"), ids("Newest"), ids("Name")]).toEqual([["y", "w", "d"], ["d", "w", "y"], ["y", "d", "w"]])
})
