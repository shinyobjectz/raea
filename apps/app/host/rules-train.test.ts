// A rule trained into the fingerprint (rules-train.ts): the moments its notes pinned become `raea fingerprint teach`
// labels, bad there and in the box the note's mark drew; a hand edit can't teach that way; a rule no axis names can
// become one, written into the fingerprint's own file.
import { describe, expect, it } from "vitest"
import { momentsOf, teachPlan, withAxis } from "./rules-train"
import type { Correction } from "./taste"

const note: Correction = { id: "c-1", when: "2026-11-16", project: "p-reel", item: "i-1", kind: "watch", by: "note", said: "1. [0:30.1 · 59%, 71%] the caption sits on the goose's head" }

describe("teaching a rule's moments", () => {
  it("reads a note's moments as the feed writes them", () => {
    expect(momentsOf("[0:30.1 · 59%, 71%] here, and [1:02] there")).toEqual([{ at: 30.1, pin: [0.59, 0.71] }, { at: 62 }])
    expect(momentsOf("no moment at all")).toEqual([])
  })

  it("labels the moment bad, in the box the note's mark drew on the frame", () => {
    const item = {
      id: "i-1",
      type: "watch",
      notes: [{ text: "the caption", pin: { marks: [{ kind: "box", t: 30.1, points: [[0.52, 0.66], [0.7, 0.8]] as [number, number][] }] } }],
      // a box on the spectrogram at the same moment is time and pitch, not a place in the frame
      comments: [{ text: "x", marks: [{ kind: "box", on: "sound", t: 30.1, points: [[0.1, 0.1], [0.2, 0.2]] as [number, number][] }] }],
    }
    expect(teachPlan(note, item, "/m/cut.mp4", "caption cover", "Words never cover the action.")).toEqual([
      { args: ["fingerprint", "teach", "/m/cut.mp4", "--axis", "caption cover", "--at", "30.10", "--bad", "--box", "0.520,0.660,0.700,0.800", "--words", "Words never cover the action.", "--project", "p-reel"] },
    ])
    expect(teachPlan(note, { id: "i-1", type: "watch" }, "/m/cut.mp4", "dark", "w")[0]).toEqual({ args: ["fingerprint", "teach", "/m/cut.mp4", "--axis", "dark", "--at", "30.10", "--bad", "--words", "w", "--project", "p-reel"] })
  })

  it("says why it can't teach: a hand edit, a note on no moment, no media, a kind with no moments", () => {
    const item = { id: "i-1", type: "watch" }
    expect(teachPlan({ ...note, by: "edit" }, item, "/m/cut.mp4", "dark", "w")).toEqual([{ skip: "a hand edit: teaching it needs the before and after files" }])
    expect(teachPlan({ ...note, said: "too dark" }, item, "/m/cut.mp4", "dark", "w")).toEqual([{ skip: "the note isn't pinned to a moment" }])
    expect(teachPlan(note, item, undefined, "dark", "w")).toEqual([{ skip: "its item or its media isn't on this Mac any more" }])
    expect(teachPlan(note, { id: "i-1", type: "read" }, "/m/a.md", "dark", "w")).toEqual([{ skip: "a read item has no moment to teach" }])
  })
})

describe("a new axis for a rule", () => {
  const src = `// A fingerprint.\nimport { fingerprint } from "raea/brief";\n\nexport default fingerprint(${JSON.stringify({ name: "me", axes: [{ name: "blur", words: ["a blurry picture"], modality: "picture" }] }, null, 2)});\n`

  it("joins the fingerprint's own file, judged by its words, in a group of the person's rules", () => {
    const out = withAxis(src, { fp: "me", name: "Caption Cover", words: "a caption covering the action", modality: "picture" })
    expect(out.startsWith('// A fingerprint.\nimport { fingerprint } from "raea/brief";\n\nexport default fingerprint({')).toBe(true)
    const fp = JSON.parse(/fingerprint\(([\s\S]*)\);\n$/.exec(out)![1]) as { axes: object[] }
    expect(fp.axes[1]).toEqual({ name: "caption cover", words: ["a caption covering the action"], modality: "picture", scope: "moment", polarity: "bad", word_head: true, group: "your rules" })
  })

  it("refuses a name it has, a name that isn't one, too few words, and a file that isn't plain data", () => {
    expect(() => withAxis(src, { fp: "me", name: "blur", words: "a blurry picture again", modality: "picture" })).toThrow("already has an axis blur")
    expect(() => withAxis(src, { fp: "me", name: "Caption/Cover!", words: "a caption covering it", modality: "picture" })).toThrow("a word or two in lowercase")
    expect(() => withAxis(src, { fp: "me", name: "cover", words: "bad", modality: "picture" })).toThrow("in a few words")
    expect(() => withAxis("export default fingerprint(base());\n", { fp: "me", name: "cover", words: "a caption covering it", modality: "picture" })).toThrow("isn't the plain data")
  })
})
