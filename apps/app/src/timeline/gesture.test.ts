import { describe, expect, it } from "vitest"
import { actionOps, attributeOps, copyOf, cutAfter, cutBefore, dragOp, dropCopies, pasteOps, pickOf } from "./gesture"
import { apply, applyAll, empty, find, type Timeline } from "./sdk"
import { actionOf, KEYS, tip } from "./shortcuts"

const film = (): Timeline => ({
  ...empty(30),
  tracks: [
    { id: "text-1", kind: "text", clips: [{ id: "title", kind: "text", start: 40, length: 30 }] },
    { id: "main", kind: "main", clips: [{ id: "a", kind: "video", start: 0, length: 30 }, { id: "b", kind: "video", start: 30, length: 60 }, { id: "c", kind: "video", start: 90, length: 30 }] },
  ],
})

describe("a drag on the timeline", () => {
  it("moves a clip, snapping its nearer edge to a clip's edge or the playhead, and says where", () => {
    // the title (40-70) dragged 18 later: its end (88) is within 4 of b's end (90)
    expect(dragOp(film(), { id: "title", grip: "body", ids: ["title"] }, 18, { within: 4 })).toEqual({ op: { op: "move", ids: ["title"], by: 20 }, to: { at: 90, what: "clip" } })
    expect(dragOp(film(), { id: "title", grip: "body", ids: ["title"] }, 13, { within: 4, playhead: 55 }).op).toEqual({ op: "move", ids: ["title"], by: 15 })
    // Cmd held: where the pointer is, no snap
    expect(dragOp(film(), { id: "title", grip: "body", ids: ["title"] }, 18, { within: 4, free: true })).toEqual({ op: { op: "move", ids: ["title"], by: 18 }, to: undefined })
    expect(dragOp(film(), { id: "title", grip: "body", ids: ["title"] }, 0.2, { within: 4 })).toEqual({})
  })

  it("trims an edge, snapping it", () => {
    expect(dragOp(film(), { id: "title", grip: "end", ids: ["title"] }, 19, { within: 4 }).op).toEqual({ op: "trim", id: "title", edge: "end", to: 90 })
    expect(dragOp(film(), { id: "title", grip: "start", ids: ["title"] }, -9, { within: 4 }).op).toEqual({ op: "trim", id: "title", edge: "start", to: 30 })
  })
})

describe("a drag with Option held (TL3b)", () => {
  it("leaves the clips where they were and puts a copy down where they would have gone", () => {
    const t = film()
    // the title (40-70) dragged 60 on: a copy at 100, the title still at 40
    const ops = dropCopies(t, { op: "move", ids: ["title"], by: 60 })
    expect(ops).toEqual([{ op: "add", kind: "text", track: "text-1", clip: { id: "title+", kind: "text", start: 100, length: 30 } }])
    const after = applyAll(t, ops).timeline
    expect([find(after, "title")!.clip.start, find(after, "title+")!.clip.start]).toEqual([40, 100])
    // on the magnet's main track the copy goes in at the nearest cut, the rest moving on: dropped at 95, nearer c's
    // start (90) than its end (120), it goes in before c
    const main = applyAll(t, dropCopies(t, { op: "move", ids: ["a"], by: 95 })).timeline
    expect(main.tracks.find((k) => k.id === "main")!.clips.map((c) => `${c.id} ${c.start}`)).toEqual(["a 0", "b 30", "a+ 90", "c 120"])
    // carried to another track: the copy goes on that one
    const over = dropCopies({ ...t, tracks: [...t.tracks, { id: "text-2", kind: "text", clips: [] }] }, { op: "move", ids: ["title"], by: 0, track: "text-2" })
    expect(over).toEqual([{ op: "add", kind: "text", track: "text-2", clip: { id: "title+", kind: "text", start: 40, length: 30 } }])
    // a trim isn't a move: it is made as it is
    expect(dropCopies(t, { op: "trim", id: "a", edge: "end", to: 20 })).toEqual([{ op: "trim", id: "a", edge: "end", to: 20 }])
  })
})

describe("speed by an edge and level by a key (TL6a, TL8a)", () => {
  const footage = (): Timeline => ({ ...film(), magnet: false, tracks: [{ id: "overlay-1", kind: "overlay", clips: [{ id: "f", kind: "video", start: 30, length: 60, in: 0, source: 300 }] }, { id: "sound-1", kind: "sound", clips: [{ id: "s", kind: "audio", start: 0, length: 90, in: 0, volume: 0.5 }] }] })
  it("Option on an edge plays the footage faster or slower so it ends where the edge is let go", () => {
    // its end dragged from 90 to 60: 60 frames of footage in 30, twice as fast
    expect(dragOp(footage(), { id: "f", grip: "end", ids: ["f"] }, -30, { within: 0, speed: true })).toEqual({ op: { op: "set", id: "f", set: { speed: 2 } }, to: undefined })
    // its start dragged from 30 to 0: its 60 frames in 90, two thirds as fast, its end kept at 90 by a move back
    const r = dragOp(footage(), { id: "f", grip: "start", ids: ["f"] }, -30, { within: 0, speed: true })
    expect([r.op, r.also]).toEqual([{ op: "set", id: "f", set: { speed: 0.667 } }, { op: "move", ids: ["f"], by: -30 }])
    const after = applyAll(footage(), [r.op!, r.also!]).timeline
    expect(find(after, "f")!.clip).toMatchObject({ start: 0, length: 90, speed: 0.667 })
    // without Option it is a trim
    expect(dragOp(footage(), { id: "f", grip: "end", ids: ["f"] }, -30, { within: 0 }).op).toEqual({ op: "trim", id: "f", edge: "end", to: 60 })
  })

  it("Cmd+. and Cmd+, step a heard clip's level a tenth of a decibel; a still or words aren't heard", () => {
    const t = footage()
    expect(actionOps(t, "louder", ["s", "f"], 0)).toEqual([{ op: "set", id: "s", set: { volume: 0.5058 } }, { op: "set", id: "f", set: { volume: 1.0116 } }])
    expect(actionOps(t, "quieter", ["s"], 0)).toEqual([{ op: "set", id: "s", set: { volume: 0.4943 } }])
    expect(actionOps(film(), "louder", ["title"], 0)).toEqual([])
    // a keyed level takes a key at the playhead
    const keyed = applyAll(t, [{ op: "key", id: "s", prop: "volume", at: 0, value: 1 }, { op: "key", id: "s", prop: "volume", at: 60, value: 1 }]).timeline
    expect(actionOps(keyed, "louder", ["s"], 30)).toEqual([{ op: "key", id: "s", prop: "volume", at: 30, value: 1.0116 }])
    expect([actionOf({ key: "r", metaKey: true }), actionOf({ key: "B", shiftKey: true }), actionOf({ key: ".", metaKey: true }), actionOf({ key: ",", metaKey: true })]).toEqual(["speed", "curve", "louder", "quieter"])
  })
})

describe("the timeline's keys", () => {
  it("are CapCut's, each with its tooltip", () => {
    expect(actionOf({ key: "b", metaKey: true })).toBe("split")
    expect(actionOf({ key: "B", metaKey: true, shiftKey: true })).toBe("split-all")
    expect(actionOf({ key: "b" })).toBe("blade")
    expect(actionOf({ key: "q" })).toBe("delete-left")
    expect(actionOf({ key: "ArrowLeft", shiftKey: true })).toBe("frames-back")
    expect(actionOf({ key: "Z", shiftKey: true })).toBe("fit")
    expect(actionOf({ key: "z", ctrlKey: true })).toBe("undo")
    expect(actionOf({ key: "x" })).toBeUndefined()
    // Option+G on a Mac types ©: read by the key's code
    expect(actionOf({ key: "©", code: "KeyG", altKey: true })).toBe("compound")
    expect(actionOf({ key: "g", code: "KeyG", altKey: true, shiftKey: true })).toBe("uncompound")
    expect(tip("split")).toBe("Split at the playhead (⌘B)")
    // no two actions share a key
    const all = Object.values(KEYS).flatMap((k) => k.keys.map((x) => `${x.key}|${!!x.mod}|${!!x.shift}|${!!x.alt}`))
    expect(new Set(all).size).toBe(all.length)
  })

  it("act on the picked clips under the playhead, else on what is under it", () => {
    const t = film()
    expect(actionOps(t, "split", ["b"], 50)).toEqual([{ op: "split", at: 50, ids: ["b"] }])
    expect(actionOps(t, "split", [], 50)).toEqual([{ op: "split", at: 50 }])
    expect(actionOps(t, "split", [], 30)).toEqual([])
    // Q with nothing picked and two clips under the playhead: the main track's
    expect(actionOps(t, "delete-left", [], 50)).toEqual([{ op: "cut", id: "b", side: "left", at: 50 }])
    expect(actionOps(t, "delete-right", ["title"], 50)).toEqual([{ op: "cut", id: "title", side: "right", at: 50 }])
    expect(actionOps(t, "delete", [], 50)).toEqual([])
    const r = apply(t, actionOps(t, "toggle", ["a"], 0)[0])
    expect(r.ok && r.timeline.tracks[1].clips[0].off).toBe(true)
  })

  it("step to the cut before and after, and pick by the playhead", () => {
    const t = film()
    expect([cutBefore(t, 50), cutAfter(t, 50), cutBefore(t, 0), cutAfter(t, 500)]).toEqual([40, 70, 0, 500])
    expect(pickOf(t, "pick-left", 70)).toEqual(["title", "a"])
    expect(pickOf(t, "pick-right", 70)).toEqual(["c"])
    expect(pickOf(t, "pick-all", 0)?.length).toBe(4)
    expect(pickOf(t, "play", 0)).toBeUndefined()
  })
})

describe("copy, paste and attributes (TL3f)", () => {
  it("copied clips are put down at the playhead on their own tracks, under new ids", () => {
    const t = film()
    const c = copyOf(t, ["title", "b"])!
    expect(c.clips.map((x) => [x.track, x.clip.start])).toEqual([["text-1", 10], ["main", 0]])
    const pasted = applyAll(t, pasteOps(t, c, 200)).timeline
    expect(find(pasted, "title+")).toMatchObject({ track: { id: "text-1" }, clip: { start: 210, length: 30 } })
    // the main track has no gap: the copy of b goes on its end
    expect(find(pasted, "b+")!.clip.start).toBe(120)
    expect(copyOf(t, [])).toBeUndefined()
  })

  it("a clip's attributes go onto the picked ones: its values, its level and fades, its speed, its keys", () => {
    let t = film()
    for (const op of [{ op: "set", id: "a", set: { props: { scale: 1.2 }, volume: 0.5, fadeIn: 5 } }, { op: "key", id: "a", prop: "opacity", at: 0, value: 0 }, { op: "key", id: "a", prop: "opacity", at: 10, value: 1, ease: "hold" }] as const) t = applyAll(t, [op]).timeline
    t = applyAll(t, [{ op: "key", id: "c", prop: "opacity", at: 3, value: 0.3 }]).timeline
    const after = applyAll(t, attributeOps(t, find(t, "a")!.clip, ["a", "c"])).timeline
    expect(find(after, "c")!.clip).toMatchObject({ props: { scale: 1.2 }, volume: 0.5, fadeIn: 5, keys: { opacity: [{ at: 0, value: 0 }, { at: 10, value: 1, ease: "hold" }] } })
  })
})
