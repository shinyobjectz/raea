import { describe, expect, it } from "vitest"
import { failedRun, headline, median, tally } from "./tally"

describe("a run's tally", () => {
  it("counts P0 and P1, sets Shane's two calls apart, and lists clef's misses", () => {
    const t = tally("r", [
      { id: "m-safe-area-1", name: "a caption in the bottom zone", pass: false, rank: "P1" },
      { id: "m-cue-2", name: "SALE on 0.4 s before the voice says it", pass: false, rank: "P1" },
      { id: "m-cue-3", name: "the card comes 0.6 s after its word", pass: false, rank: "P1" },
      { id: "j-point", name: "point (poor)", pass: false, rank: "P0" },
      { id: "j-own", name: "own (weak)", pass: false, rank: "P2" },
      { id: "j-pace", name: "pace", pass: true },
    ], "v2")
    expect(t.p1).toBe(4)
    expect(t.ours).toEqual(["m-cue-3", "j-point"])
    expect(t.clef).toEqual({ point: "P0", own: "P2" })
  })
  it("leads with the failures and keeps them out of the rendered runs' medians", () => {
    const ok = tally("a", [{ id: "m-cue-3", name: "late", pass: false, rank: "P1" }, { id: "j-own", name: "own", pass: false, rank: "P2" }], "v1")
    expect(headline([failedRun("f", "compose"), ok, failedRun("g", "compose")])).toEqual({ failed: 2, runs: 3, ours: 1, worst: 1, clef: 1 })
    expect(headline([failedRun("f", "compose")]).ours).toBeNaN()
  })
  it("takes the median of an even set as the mean of the middle two", () => {
    expect(median([0, 1, 1, 0])).toBe(0.5)
    expect(median([3, 1, 2])).toBe(2)
  })
})
