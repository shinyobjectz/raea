import { describe, expect, it } from "vitest"
import { cluster, MIN, merge, wordBlocks } from "./lod"

describe("the strip at every zoom", () => {
  const words = [
    { text: "This", from: 0, to: 10, i: 0 },
    { text: "is", from: 10, to: 14, i: 1 },
    { text: "raea.", from: 14, to: 30, i: 2 },
    { text: "Make", from: 60, to: 70, i: 3 },
    { text: "anything", from: 70, to: 90, i: 4 },
  ]
  it("shows words when they're wide enough, phrases when they aren't, and never a block under MIN px", () => {
    expect(wordBlocks(words, 10, 30).map((b) => b.text)).toEqual(["This", "is", "raea.", "Make", "anything"])
    // at 3 px a frame only the narrow word joins a neighbour: "is" (12 px) joins "This"; the wide ones stand alone
    expect(wordBlocks(words, 3, 30).map((b) => b.text)).toEqual(["This is", "raea.", "Make", "anything"])
    expect(wordBlocks(words, 0.5, 30).map((b) => b.text)).toEqual(["This is raea. Make anything"])
    // a word whose end runs past the next one's start is cut back to it, so blocks never overlap
    expect(wordBlocks([{ text: "a", from: 0, to: 40, i: 0 }, { text: "b", from: 30, to: 60, i: 1 }], 10, 30).map((b) => [b.from, b.to])).toEqual([[0, 30], [30, 60]])
    // a block narrower than MIN is only ever one cut off by a long silence on both sides
    for (const px of [0.05, 0.2, 1, 3, 10]) {
      const bs = wordBlocks(words, px, 30)
      bs.forEach((b, i) => {
        if ((b.to - b.from) * px >= MIN || bs.length === 1) return
        expect(i === 0 || b.from - bs[i - 1].to >= 60).toBe(true)
        expect(i === bs.length - 1 || bs[i + 1].from - b.to >= 60).toBe(true)
      })
    }
    // far out, everything near enough folds into one run
    expect(wordBlocks(words, 0.2, 30)).toHaveLength(1)
  })
  it("keeps a long silence as a gap", () => {
    expect(merge([{ from: 0, to: 2, text: "a", of: [0] }, { from: 500, to: 502, text: "b", of: [1] }], 0.1, MIN, 60)).toHaveLength(2)
  })
  it("folds markers that would touch into one that counts them", () => {
    expect(cluster([100, 103, 400], 1).map((c) => c.of)).toEqual([[0, 1], [2]])
    expect(cluster([100, 103, 400], 10).map((c) => c.of)).toEqual([[0], [1], [2]])
  })
})
