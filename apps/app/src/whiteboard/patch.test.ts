import { expect, test } from "vitest"
import { applyPatch, checkPlan, planWrite, summarize } from "./patch"
import type { BoardPlan } from "./plan"

const plan: BoardPlan = {
  title: "Act one",
  sections: [
    { id: "s1", title: "Ideas", notes: [{ id: "a", text: "Open on the forum" }, { id: "b", text: "Crowd noise" }] },
    { id: "s2", title: "Refs", kind: "refs", notes: [{ id: "c", text: "Poster", item: "i-1" }] },
  ],
  links: [{ from: "a", to: "c" }],
}

test("a patch changes notes by id, adds new ones to a named section, and moves one between sections", () => {
  const p = applyPatch(plan, { notes: [{ id: "a", hue: "pink" }, { id: "d", section: "s2", text: "Bust" }, { id: "b", section: "s2" }] })
  expect(p.sections[0].notes).toEqual([{ id: "a", text: "Open on the forum", hue: "pink" }])
  expect(p.sections[1].notes.map((n) => n.id)).toEqual(["c", "d", "b"])
  expect(plan.sections[0].notes).toHaveLength(2) // the old plan is untouched
})

test("removing a note drops its links; removing a link names it FROM->TO", () => {
  expect(applyPatch(plan, { remove: ["c"] }).links).toBeUndefined()
  expect(applyPatch(plan, { remove: ["a->c"] }).links).toBeUndefined()
  expect(applyPatch(plan, { links: [{ from: "a", to: "c", label: "echo" }] }).links).toEqual([{ from: "a", to: "c", label: "echo" }])
})

test("a new note needs its section and text", () => {
  expect(() => applyPatch(plan, { notes: [{ id: "z", text: "x" }] })).toThrow(/section/)
  expect(() => applyPatch(plan, { notes: [{ id: "z", section: "nope", text: "x" }] })).toThrow(/no section nope/)
})

test("plans with a repeated id or a dangling link are refused", () => {
  expect(() => checkPlan({ title: "t", sections: [{ id: "a", title: "x", notes: [{ id: "a", text: "" }] }] })).toThrow(/twice/)
  expect(() => checkPlan({ ...plan, links: [{ from: "a", to: "q" }] })).toThrow(/isn't on the board/)
  expect(() => checkPlan(plan)).not.toThrow()
})

test("a write's plan elements win over the file's copies; dropped plan elements and removed ones are deleted; people's drawing is left alone", () => {
  const file = [
    { id: "a", version: 7, customData: { plan: true } },
    { id: "a-label", version: 3, containerId: "a", customData: { plan: true } },
    { id: "old", version: 2, customData: { plan: true } },
    { id: "pen", version: 9 },
    { id: "doodle", version: 4 },
  ]
  const out = planWrite([{ id: "a" }, { id: "a-label", containerId: "a" }], file, ["doodle"])
  const by = Object.fromEntries(out.map((e) => [e.id, e]))
  expect(by.a).toMatchObject({ version: 8, customData: { plan: true } })
  expect(by["a-label"].version).toBe(4)
  expect(by.old).toMatchObject({ isDeleted: true, version: 3 })
  expect(by.doodle).toMatchObject({ isDeleted: true, version: 5 })
  expect(by.pen).toBeUndefined()
})

test("an agent reads labels as their container's text, and arrows as what they join", () => {
  const s = summarize([
    { id: "f", type: "frame", name: "Ideas", customData: { plan: true } },
    { id: "a", type: "rectangle", frameId: "f", customData: { plan: true } },
    { id: "a-label", type: "text", text: "Open on the forum", containerId: "a" },
    { id: "x", type: "arrow", startBinding: { elementId: "a" }, endBinding: { elementId: "b" } },
    { id: "gone", type: "rectangle", isDeleted: true },
  ])
  expect(s).toEqual([
    { id: "f", kind: "frame", text: "Ideas", by: "plan" },
    { id: "a", kind: "rectangle", text: "Open on the forum", frame: "f", by: "plan" },
    { id: "x", kind: "arrow", from: "a", to: "b", by: "person" },
  ])
})
