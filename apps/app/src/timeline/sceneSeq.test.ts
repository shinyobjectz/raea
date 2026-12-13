// What the stage shows of a timeline's edit to a scene before the file is opened again (raea docs/timeline.feature
// TL13a): the sequences retimed by name, as their props would be written.
import { describe, expect, it } from "vitest"
import { fromSequences } from "./sdk"
import { retimings, undoneMoves } from "./sceneSeq"

const row = (i: number, from: number, to: number, o: { named?: string; base?: number; lane?: number; written?: number } = {}) => ({ i, name: "Sequence", label: o.named ?? "Sequence", from, to, lane: o.lane ?? 0, ...o })

describe("retimings", () => {
  // (a row's i is its place among the file's elements, as the host counts them)
  const parts = [row(13, 0, 60, { named: "Mug" }), row(17, 125, 185, { named: "Crate" }), row(19, 130, 150, { named: "Lid", base: 125, lane: 1 })]

  it("a move: its from as written (from the parent's start) and its length", () => {
    expect(retimings(parts, [{ op: "move", i: 17, from: 217, to: 277 }])).toEqual({ Crate: { from: 217, durationInFrames: 60 } })
    // nested: counted from its parent's start; at least a frame long, as the host writes it
    expect(retimings(parts, [{ op: "move", i: 19, from: 140.4, to: 140 }])).toEqual({ Lid: { from: 15, durationInFrames: 1 } })
    // one shown cut where the scene ends, carried as shown: as long as its code says (as the host writes it)
    const cut = [row(13, 0, 60, { named: "Mug" }), row(17, 217, 271, { named: "Crate", written: 60 })]
    expect(retimings(cut, [{ op: "move", i: 17, from: 125, to: 179 }])).toEqual({ Crate: { from: 125, durationInFrames: 60 } })
    expect(retimings(cut, [{ op: "move", i: 17, from: 217, to: 260 }])).toEqual({ Crate: { from: 217, durationInFrames: 43 } })
  })

  it("a delete: no frames; an edit after it names an element before it (the places after it moved)", () => {
    expect(retimings(parts, [{ op: "delete", i: 17 }, { op: "move", i: 13, from: 100, to: 160 }])).toEqual({ Crate: { from: 0, durationInFrames: 0 }, Mug: { from: 100, durationInFrames: 60 } })
    expect(retimings(parts, [{ op: "delete", i: 13 }, { op: "move", i: 17, from: 100, to: 160 }])).toBeNull()
  })

  it("waits for the file: a split, a sequence with no name of its own or one it shares", () => {
    expect(retimings(parts, [{ op: "split", i: 17, at: 150 }])).toBeNull()
    expect(retimings([row(0, 0, 60), row(1, 60, 120, { named: "B" })], [{ op: "move", i: 0, from: 10, to: 70 }])).toBeNull()
    expect(retimings([row(0, 0, 60, { named: "A" }), row(1, 60, 120, { named: "A" })], [{ op: "move", i: 1, from: 70, to: 130 }])).toBeNull()
    // an element that isn't one of its sequences
    expect(retimings(parts, [{ op: "move", i: 14, from: 5, to: 65 }])).toBeNull()
    expect(retimings(parts, [])).toBeNull()
  })
})

describe("undoneMoves", () => {
  const before = fromSequences([row(0, 0, 60, { named: "Mug" }), row(1, 125, 185, { named: "Crate" })], 30)

  it("each moved sequence back where the step found it", () => {
    expect(undoneMoves({ before, edits: [{ op: "move", i: 1, from: 217, to: 277 }] })).toEqual([{ op: "move", i: 1, from: 125, to: 185 }])
  })

  it("none for a step that changed what sequences there are", () => {
    expect(undoneMoves({ before, edits: [{ op: "split", i: 1, at: 150 }] })).toBeNull()
    expect(undoneMoves({ before, edits: [{ op: "delete", i: 0 }] })).toBeNull()
  })
})
