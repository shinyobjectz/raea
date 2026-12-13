import { describe, expect, it } from "vitest"
import { againIn, askedOf, GONE, TWO } from "./again"
import { applyAll, find, fromSequences, type SeqRow, type Timeline } from "./sdk"

// A composition of two scenes and two pieces of footage as the host lists it (ids are the elements' places in the
// code: seq-N), read again after an edit that adds or takes an element: the places after it move on
const row = (i: number, from: number, to: number, o: Partial<SeqRow> = {}): SeqRow => ({ i, name: "Sequence", label: `Scene ${i}`, from, to, lane: 0, ...o }) as SeqRow
const footage = (i: number, file: string, from: number, to: number, startFrom = 0): SeqRow => row(i, from, to, { name: "Video", label: file, media: "video", startFrom, file } as Partial<SeqRow>)
const comp = (rows: SeqRow[]): Timeline => fromSequences(rows, 30)

describe("an action's answer finds its clip again (B6c)", () => {
  const before = comp([row(0, 0, 90), row(1, 90, 180), footage(2, "a.mp4", 0, 90), footage(3, "b.mp4", 90, 180, 30)])
  const b = find(before, "seq-3")!.clip
  const asked = askedOf(b)

  it("in a composition, by what it plays, wherever an edit made meanwhile moved its id", () => {
    expect(againIn(before, asked, true)).toEqual({ id: "seq-3" })
    // a.mp4 split while b.mp4 was being retouched: the host lists a.mp4's second half as a new element before b's
    const split = comp([row(0, 0, 90), row(1, 90, 180), footage(2, "a.mp4", 0, 45), footage(3, "a.mp4", 45, 90, 45), footage(4, "b.mp4", 90, 180, 30)])
    expect(find(split, "seq-3")!.clip.props?.file).toBe("a.mp4")
    expect(againIn(split, asked, true)).toEqual({ id: "seq-4" })
    // the first scene deleted: every place after it moves back one
    const deleted = comp([row(0, 90, 180), footage(1, "a.mp4", 0, 90), footage(2, "b.mp4", 90, 180, 30)])
    expect(againIn(deleted, asked, true)).toEqual({ id: "seq-2" })
  })

  it("refuses when its clip is gone or two clips play what it played", () => {
    // b.mp4 itself deleted, or moved, or trimmed from its start
    expect(againIn(comp([row(0, 0, 90), footage(1, "a.mp4", 0, 90)]), asked, true)).toEqual({ why: GONE })
    expect(againIn(comp([footage(0, "b.mp4", 120, 210, 30)]), asked, true)).toEqual({ why: GONE })
    expect(againIn(comp([footage(0, "b.mp4", 100, 180, 40)]), asked, true)).toEqual({ why: GONE })
    // a copy of it laid over it on a track of its own: which one isn't known
    expect(againIn(comp([footage(0, "b.mp4", 90, 180, 30), footage(1, "b.mp4", 90, 180, 30)]), asked, true)).toEqual({ why: TWO })
  })

  it("on the editor's own model, by its id, which an edit never moves to another clip", () => {
    const film: Timeline = { ...comp([]), tracks: [{ id: "main", kind: "main", clips: [{ id: "scene-1", kind: "video", name: "Scene 1", start: 0, length: 90, in: 0 }, { id: "scene-2", kind: "video", name: "Scene 2", start: 90, length: 90, in: 90 }] }] }
    const two = askedOf(find(film, "scene-2")!.clip)
    const cut = applyAll(film, [{ op: "split", at: 45, ids: ["scene-1"] }]).timeline
    expect(againIn(cut, two, false)).toEqual({ id: "scene-2" })
    expect(againIn(applyAll(film, [{ op: "remove", ids: ["scene-2"] }]).timeline, two, false)).toEqual({ why: GONE })
  })
})
