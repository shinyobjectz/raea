import { expect, test } from "vitest"
import { layout, wrap, type BoardPlan } from "./plan"

const plan: BoardPlan = {
  title: "t",
  sections: [
    { id: "s1", title: "Flow", kind: "flow", notes: [{ id: "a", text: "one" }, { id: "b", text: "two" }] },
    { id: "s2", title: "Refs", kind: "refs", notes: [{ id: "r", text: "a caption long enough to need more than one line under its poster", item: "i-1" }] },
  ],
  links: [{ from: "a", to: "r", label: "see" }],
}

test("a caption wraps to the poster's width, three lines at most, cut with an ellipsis", () => {
  expect(wrap("short")).toEqual(["short"])
  const long = wrap("word ".repeat(40))
  expect(long).toHaveLength(3)
  expect(long.every((l) => l.length <= 34)).toBe(true)
  expect(long[2].endsWith("…")).toBe(true)
})

test("every laid-out element has an id the plan decides, so laying it out again replaces rather than adds", () => {
  const a = layout(plan, () => "poster.jpg").skeletons
  const b = layout(plan, () => "poster.jpg").skeletons
  expect(a.map((e) => e.id)).toEqual(b.map((e) => e.id))
  expect(a.every((e) => typeof e.id === "string")).toBe(true)
  expect(a.map((e) => e.id)).toEqual(expect.arrayContaining(["a->b", "a->r", "r", "r-cap", "s1", "s2"]))
})

test("refs stack one poster to a row, with the caption under it", () => {
  const { skeletons } = layout(plan, () => "poster.jpg")
  const img = skeletons.find((e) => e.id === "r")
  const cap = skeletons.find((e) => e.id === "r-cap")
  expect(cap.x).toBe(img.x)
  expect(cap.y).toBeGreaterThan(img.y + img.height)
  expect(cap.text.split("\n").length).toBe(2)
})
