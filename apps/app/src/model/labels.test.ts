import { describe, expect, test } from "vitest"
import { boxOf, cleanLabel, cleanLabels, inTime, LABELS_MAX, parsePlace, TAG_MAX } from "./labels"

describe("an agent's labels, cleaned (raea docs/callouts.feature CO1, CO2a)", () => {
  test("a tag, a box put in order and held to the picture, a paragraph", () => {
    expect(cleanLabel({ text: "  v1,  hook first ", box: [0.5, 1.2, 0, -0.1], detail: " Opens on the hook. " })).toEqual({ text: "v1, hook first", box: [0, 0, 0.5, 1], detail: "Opens on the hook." })
  })

  test("a long tag is cut at a word and the rest goes first in its paragraph", () => {
    const text = "The second cut, which opens on the product shot and holds it for three seconds before the hook"
    const l = cleanLabel({ text, point: [0.5, 0.5], detail: "More." })
    if (typeof l === "string") throw new Error(l)
    expect(l.text.length).toBeLessThanOrEqual(TAG_MAX)
    expect(l.text.endsWith("…")).toBe(true)
    expect(`${l.text.slice(0, -1)} ${l.detail}`.replace(/\s+/g, " ")).toBe(`${text} More.`)
  })

  test("what can't be read is said, naming the label", () => {
    expect(cleanLabel({ box: [0, 0, 1, 1] })).toMatch(/needs its text/)
    expect(cleanLabel({ text: "Left", box: [0, 0, 1] })).toMatch(/"Left": box is/)
    expect(cleanLabel({ text: "Left", box: [0, 0, 1, 1], point: [0.5, 0.5] })).toMatch(/one place/)
    expect(cleanLabel({ text: "Late", t: "soon" })).toMatch(/seconds/)
    expect(cleanLabel({ text: "Shot", frame: -1 })).toMatch(/from 0/)
  })

  test("a film's span in order, a storyboard's still, a scene's part", () => {
    expect(cleanLabel({ text: "Hook", box: [0, 0, 1, 1], t: 5, to: 3 })).toEqual({ text: "Hook", box: [0, 0, 1, 1], t: 3, to: 5 })
    expect(cleanLabel({ text: "Shot 2", point: [0.2, 0.3], frame: 1.7 })).toEqual({ text: "Shot 2", point: [0.2, 0.3], frame: 1 })
    expect(cleanLabel({ text: "The car", part: " hero-car ", entry: "e1" })).toEqual({ text: "The car", part: "hero-car", entry: "e1" })
  })

  test("up to LABELS_MAX, the rest said", () => {
    const many = Array.from({ length: LABELS_MAX + 2 }, (_, i) => ({ text: `L${i}`, point: [0, 0] }))
    const r = cleanLabels([...many, { nope: 1 }])
    expect(r.labels).toHaveLength(LABELS_MAX)
    expect(r.refused).toHaveLength(3)
    expect(cleanLabels(undefined)).toEqual({ labels: [], refused: [] })
    expect(cleanLabels({}).refused[0]).toMatch(/a list/)
  })
})

describe("raea show's --label places (CO2b)", () => {
  test("a box, a point, a still, a film's span, a part", () => {
    expect(parsePlace("0,0,.5,1")).toEqual({ box: [0, 0, 0.5, 1] })
    expect(parsePlace(".25,.5")).toEqual({ point: [0.25, 0.5] })
    expect(parsePlace("0,0,.5,1#2@3-5")).toEqual({ box: [0, 0, 0.5, 1], frame: 1, t: 3, to: 5 })
    expect(parsePlace("#3")).toEqual({ frame: 2 })
    expect(parsePlace("@12.5")).toEqual({ t: 12.5 })
    expect(parsePlace("part=hero-car")).toEqual({ part: "hero-car" })
  })

  test("what isn't a place is said", () => {
    expect(parsePlace("left")).toMatch(/isn't a place/)
    expect(parsePlace("0,0,1")).toMatch(/four numbers/)
    expect(parsePlace("#0")).toMatch(/from 1/)
    expect(parsePlace("")).toMatch(/isn't a place/)
  })
})

describe("where and when a label is drawn", () => {
  test("a point is a box of no size; a part is no place on the picture", () => {
    expect(boxOf({ text: "a", point: [0.2, 0.4] })).toEqual([0.2, 0.4, 0.2, 0.4])
    expect(boxOf({ text: "a", part: "k" })).toBeNull()
  })

  test("a film's label within half a second of its moment, or in its span (CO3b)", () => {
    expect(inTime({ text: "a" }, 99)).toBe(true)
    expect(inTime({ text: "a", t: 2 }, 2.4)).toBe(true)
    expect(inTime({ text: "a", t: 2 }, 2.6)).toBe(false)
    expect(inTime({ text: "a", t: 2, to: 4 }, 3.9)).toBe(true)
    expect(inTime({ text: "a", t: 2, to: 4 }, 4.2)).toBe(false)
  })
})
