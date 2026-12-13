import { afterEach, describe, expect, it } from "vitest"
import { claimTimeline, editorEdit, editorSelection, setEditorApply } from "@/compositions/selection"
import { agentOps, openTimeline, touched } from "./agent"
import { applyAll, empty, type Timeline } from "./sdk"
import { lines } from "./send"

// An agent's edits on the open timeline (raea docs/timeline.feature TL9c): editor_edit as the SDK's operations, what
// they touched, what editor_selection shows, and which hand takes the edit.

const film = (): Timeline => ({
  ...empty(30),
  tracks: [
    {
      id: "main",
      kind: "main",
      clips: [
        { id: "seq-0", kind: "video", name: "Open", start: 0, length: 90, in: 0, source: 300 },
        { id: "seq-1", kind: "video", name: "Close", start: 90, length: 60, in: 0, source: 300, keys: { opacity: [{ at: 0, value: 0 }, { at: 20, value: 1 }] } },
      ],
    },
  ],
})

describe("editor_edit on the timeline", () => {
  it("takes the SDK's operations as they are, and refuses a list that isn't one", () => {
    const ops = [{ op: "split" as const, at: 45, ids: ["seq-0"] }]
    expect(agentOps(film(), { ops })).toBe(ops)
    expect(() => agentOps(film(), { ops: [] })).toThrow(/at least one/)
    expect(() => agentOps(film(), { ops: [{ at: 3 } as never] })).toThrow(/ops\[0\] has no "op"/)
  })

  it("reads the composition editor's clip number as the clip seq-i, in seconds", () => {
    const t = film()
    expect(agentOps(t, { clip: 1, delete: true })).toEqual([{ op: "remove", ids: ["seq-1"] }])
    expect(agentOps(t, { clip: 0, split: 1.5 })).toEqual([{ op: "split", at: 45, ids: ["seq-0"] }])
    // to a new span: its length first, then moved to its start
    expect(agentOps(t, { clip: 1, from: 4, to: 5 })).toEqual([
      { op: "trim", id: "seq-1", edge: "end", to: 120 },
      { op: "move", ids: ["seq-1"], by: 30 },
    ])
    expect(agentOps(t, { clip: 1, to: 4 })).toEqual([{ op: "trim", id: "seq-1", edge: "end", to: 120 }])
    expect(() => agentOps(t, { clip: 9, delete: true })).toThrow(/no clip 9/)
    expect(() => agentOps(t, { clip: 1, from: 3, to: 5 })).toThrow(/already there/)
    expect(() => agentOps(t, { clip: 1 })).toThrow(/say what happens/)
  })

  it("leaves a part on the picture to the composition editor", () => {
    expect(agentOps(film(), { part: "title", dx: 4 })).toBeUndefined()
  })

  it("rings what an edit touched, the clip it made among them", () => {
    const before = film()
    const after = applyAll(before, [{ op: "split", at: 45, ids: ["seq-0"] }]).timeline
    expect(touched(before, after).sort()).toEqual(["seq-0", "seq-0+"])
    expect(touched(before, before)).toEqual([])
  })

  it("shows an agent the timeline by id, in frames", () => {
    const o = openTimeline(film(), { frame: 12.4, picked: ["seq-1"], unsent: 2, item: { id: "i-1", title: "Reel" } })
    expect(o).toMatchObject({ item: { id: "i-1", title: "Reel" }, fps: 30, frame: 12, length: 150, picked: ["seq-1"], unsent: 2 })
    expect(o.tracks[0].clips).toEqual([
      { id: "seq-0", kind: "video", name: "Open", start: 0, length: 90 },
      { id: "seq-1", kind: "video", name: "Close", start: 90, length: 60, keyed: ["opacity"] },
    ])
  })
})

describe("which hand takes an agent's edit", () => {
  const off: (() => void)[] = []
  afterEach(() => {
    off.splice(0).forEach((f) => f())
    setEditorApply(null)
  })
  const hand = (name: string) => ({
    read: () => openTimeline(film(), { frame: 0, picked: [], unsent: 0, item: { id: name } }),
    apply: (e: { ops?: unknown; part?: string }) => (e.part ? undefined : `${name} did it`),
  })

  it("is nobody's with nothing open", () => {
    expect(editorEdit({ ops: [{ op: "split", at: 1 }] })).toEqual({ error: expect.stringMatching(/no composition open/) })
    expect(editorSelection()).toMatchObject({ open: false })
  })

  it("is the timeline opened last, and the one before it once that closes", () => {
    off.push(claimTimeline(hand("first")))
    const close = claimTimeline(hand("second"))
    expect(editorEdit({ ops: [{ op: "split", at: 1 }] })).toEqual({ done: "second did it" })
    expect(editorSelection()).toMatchObject({ open: true, timeline: { item: { id: "second" } } })
    close()
    expect(editorEdit({ ops: [{ op: "split", at: 1 }] })).toEqual({ done: "first did it" })
  })

  it("goes on to the composition editor for a part on the picture, and says so when none is open", () => {
    off.push(claimTimeline(hand("timeline")))
    expect(editorEdit({ part: "title", dx: 3 })).toEqual({ error: expect.stringMatching(/needs the composition editor open/) })
    setEditorApply(() => "moved the title")
    expect(editorEdit({ part: "title", dx: 3 })).toEqual({ done: "moved the title" })
  })
})

describe("Send, after an agent's edit", () => {
  it("tells the agent's own steps as its own", () => {
    const before = film()
    const ops = [{ op: "remove" as const, ids: ["seq-1"] }]
    const after = applyAll(before, ops).timeline
    expect(lines([{ ops, before, after, by: "agent" }])).toEqual(['1. (yours, made through editor_edit) Deleted "Close" (00:03:00 to 00:05:00), the gap closed'])
  })
})
