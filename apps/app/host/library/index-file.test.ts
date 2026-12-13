import { describe, expect, it } from "vitest"
import { segmentsOf } from "./index-file.ts"

const round = (s: [number, number][]) => s.map(([a, b]) => [+a.toFixed(2), +b.toFixed(2)])

describe("segmentsOf", () => {
  it("joins a short first shot to the one after it (a cut a few frames in)", () => {
    expect(round(segmentsOf(15.4, [0.03, 1.3, 2.8]))).toEqual([[0, 1.3], [1.3, 2.8], [2.8, 15.4]])
  })
  it("joins a short shot to the one before it", () => {
    expect(round(segmentsOf(5, [4.6]))).toEqual([[0, 5]])
    expect(round(segmentsOf(6, [2, 2.5]))).toEqual([[0, 2.5], [2.5, 6]])
  })
  it("cuts long shots into equal windows of at most 16 s", () => {
    expect(round(segmentsOf(40, []))).toEqual([[0, 13.33], [13.33, 26.67], [26.67, 40]])
    expect(round(segmentsOf(10, [], 10))).toEqual([[0, 10]])
  })
})
