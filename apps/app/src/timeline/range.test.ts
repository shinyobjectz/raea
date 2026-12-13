// The range an export renders (raea docs/timeline.feature TL2f, CapCut's In and Out).
import { describe, expect, it } from "vitest"
import { exportSpan, markAt } from "./range"

describe("In and Out", () => {
  it("mark a range in either order", () => {
    expect(markAt(markAt(undefined, "from", 3), "to", 6)).toEqual({ from: 3, to: 6 })
    expect(markAt(markAt(undefined, "to", 6), "from", 3)).toEqual({ from: 3, to: 6 })
  })
  it("move one end, keeping the other while it is still on its side", () => {
    expect(markAt({ from: 3, to: 6 }, "from", 4)).toEqual({ from: 4, to: 6 })
    expect(markAt({ from: 3, to: 6 }, "to", 8)).toEqual({ from: 3, to: 8 })
  })
  it("start again from an In marked after the Out, or an Out before the In", () => {
    expect(markAt({ from: 3, to: 6 }, "from", 7)).toEqual({ from: 7 })
    expect(markAt({ from: 3, to: 6 }, "to", 2)).toEqual({ to: 2 })
  })
})

describe("what an export renders", () => {
  it("is the whole film with no range, or one covering all of it", () => {
    expect(exportSpan(undefined, 10)).toBeUndefined()
    expect(exportSpan({}, 10)).toBeUndefined()
    expect(exportSpan({ from: 0, to: 10 }, 10)).toBeUndefined()
    expect(exportSpan({ from: 0, to: 12 }, 10)).toBeUndefined()
  })
  it("is the span marked, an end left open running to the film's start or end", () => {
    expect(exportSpan({ from: 3, to: 6 }, 10)).toEqual([3, 6])
    expect(exportSpan({ from: 3 }, 10)).toEqual([3, 10])
    expect(exportSpan({ to: 6 }, 10)).toEqual([0, 6])
  })
  it("is nothing cut when the length isn't known", () => {
    expect(exportSpan({ from: 3 }, 0)).toBeUndefined()
  })
})
