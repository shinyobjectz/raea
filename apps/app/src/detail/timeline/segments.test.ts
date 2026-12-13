import { describe, expect, it } from "vitest"
import { cutRange, move, normalize, outLength, remove, scenesOf, split, toOutput, toSource, trim, view, whole } from "./segments"

describe("the timeline's segments", () => {
  const two: [number, number][] = [[0, 40], [63, 90]]
  it("maps the cut to the composition and back", () => {
    expect(outLength(two)).toBe(67)
    expect(toSource(two, 39)).toBe(39)
    expect(toSource(two, 40)).toBe(63)
    expect(toOutput(two, 63)).toBe(40)
    expect(toOutput(two, 50)).toBeUndefined()
  })
  it("splits at the playhead, trims an edge, removes and moves a segment", () => {
    expect(split(whole(90), 30)).toEqual([[0, 30], [30, 90]])
    expect(split(two, 40)).toEqual(two)
    expect(trim(two, 0, "end", -10, 90)).toEqual([[0, 30], [63, 90]])
    expect(trim(two, 1, "start", -100, 90)).toEqual([[0, 40], [0, 90]])
    expect(trim(two, 0, "end", -100, 90)).toEqual([[0, 1], [63, 90]])
    expect(remove(two, 0)).toEqual([[63, 90]])
    expect(remove([[0, 90]], 0)).toEqual([[0, 90]])
    expect(move(two, 1, 0)).toEqual([[63, 90], [0, 40]])
  })
  it("cuts a word out of whatever segments it touches", () => {
    expect(cutRange(whole(90), [30, 36])).toEqual([[0, 30], [36, 90]])
    expect(cutRange(two, [35, 70])).toEqual([[0, 35], [70, 90]])
  })
  it("scopes the view to a few seconds around a moment, inside the piece", () => {
    expect(view(undefined, 30, 900)).toEqual([0, 900])
    expect(view({ at: 450 }, 30, 900)).toEqual([360, 540])
    expect(view({ at: 10 }, 30, 900)).toEqual([0, 180])
    expect(view({ at: 890 }, 30, 900)).toEqual([720, 900])
  })
  it("starts with a clip a scene, and writes back only what changed", () => {
    expect(scenesOf(90, [30, 60, 120])).toEqual([[0, 30], [30, 60], [60, 90]])
    expect(normalize(scenesOf(90, [30, 60]))).toEqual(whole(90))
    expect(normalize([[0, 30], [40, 60], [60, 90]])).toEqual([[0, 30], [40, 90]])
  })
})
