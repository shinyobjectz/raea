// A note's marks drawn on its frame for the agent (note-draw.ts, note-frames.ts): where each mark is the accent, inside a
// box is tinted, everywhere else is the frame as it was; the PNG reads back as written; and a note's picture is made
// from a real still with raea media still, kept by item and comment, and removed when the note is settled.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { pngPixels } from "./media.ts"
import { colorOf, drawMarks, encodePng, INK, type Picture } from "./note-draw.ts"
import { forgetNoteFrames, noteFrame } from "./note-frames.ts"

const gray = (w: number, h: number): Picture => ({ w, h, ch: 4, data: Buffer.alloc(w * h * 4, 90) })
const at = (p: Picture, x: number, y: number) => [...p.data.subarray((y * p.w + x) * p.ch, (y * p.w + x) * p.ch + 3)]
const near = (a: number[], b: number[], d = 6) => a.every((v, i) => Math.abs(v - b[i]) <= d)

describe("a note's marks on its frame", () => {
  test("a box is the accent on its edge and tinted inside; the rest of the frame is untouched", () => {
    const out = drawMarks(gray(400, 200), [{ kind: "box", points: [[0.1, 0.2], [0.5, 0.8]] }])
    expect(out.ch).toBe(3)
    expect(near(at(out, 40, 100), INK)).toBe(true)
    const inside = at(out, 120, 100)
    expect(inside).not.toEqual([90, 90, 90])
    expect(near(inside, INK)).toBe(false)
    expect(at(out, 350, 20)).toEqual([90, 90, 90])
  })

  test("a pen's line and a mark drawn from the picture's toolbar are in their own colour; one without is the accent", () => {
    const red: [number, number, number] = [255, 77, 46]
    const out = drawMarks(gray(400, 200), [
      { kind: "pen", points: [[0.1, 0.25], [0.5, 0.25], [0.9, 0.25]], color: "#ff4d2e" },
      { kind: "box", points: [[0.1, 0.6], [0.4, 0.9]], color: "#ffd23f" },
      { kind: "arrow", points: [[0.6, 0.75], [0.9, 0.75]] },
    ])
    expect(near(at(out, 120, 50), red)).toBe(true)
    expect(near(at(out, 320, 50), red)).toBe(true)
    expect(near(at(out, 40, 150), [255, 210, 63])).toBe(true)
    expect(near(at(out, 300, 150), INK)).toBe(true)
    expect(colorOf("#ffffff")).toEqual([255, 255, 255])
    expect(colorOf("red")).toEqual(INK)
  })

  test("an arrow, a strike's dashes, a click's ring and the pin", () => {
    const out = drawMarks(gray(400, 200), [
      { kind: "arrow", points: [[0.1, 0.5], [0.9, 0.5]] },
      { kind: "strike", points: [[0.1, 0.9], [0.9, 0.9]] },
      { kind: "mark", points: [[0.5, 0.2]] },
      { kind: "box", points: [[0, 0], [1, 1]], on: "sound" },
    ], [0.8, 0.2])
    expect(near(at(out, 200, 100), INK)).toBe(true)
    // the strike is broken: along it some pixels are ink and some are the frame
    const row = Array.from({ length: 300 }, (_, i) => at(out, 50 + i, 180))
    expect(row.some((p) => near(p, INK))).toBe(true)
    expect(row.some((p) => near(p, [90, 90, 90], 1))).toBe(true)
    // the ring is drawn around the click (at least 8 pixels out), not on it
    expect(near(at(out, 208, 40), INK, 20)).toBe(true)
    expect(near(at(out, 200, 40), INK)).toBe(false)
    expect(near(at(out, 320, 40), INK)).toBe(true)
    // a box on the sound isn't on the picture
    expect(at(out, 2, 2)).toEqual([90, 90, 90])
  })

  test("the PNG reads back as the pixels it was made of", () => {
    const pic = drawMarks(gray(123, 45), [{ kind: "lasso", points: [[0.1, 0.1], [0.9, 0.2], [0.5, 0.9]] }])
    const dir = mkdtempSync(path.join(os.tmpdir(), "note-draw-"))
    writeFileSync(path.join(dir, "a.png"), encodePng(pic))
    const back = pngPixels(path.join(dir, "a.png"))
    expect([back.w, back.h, back.ch]).toEqual([123, 45, 3])
    expect(back.data.equals(pic.data)).toBe(true)
  })
})

const hasRaea = (() => {
  try {
    execFileSync(process.env.RAEA_BIN ?? "raea", ["--version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

describe.skipIf(!hasRaea)("a note's picture, kept", () => {
  const was = process.env.RAEA_PROXY_STORE
  const store = mkdtempSync(path.join(os.tmpdir(), "note-frames-"))
  process.env.RAEA_PROXY_STORE = store
  afterAll(() => (was === undefined ? delete process.env.RAEA_PROXY_STORE : (process.env.RAEA_PROXY_STORE = was)))

  test("made from the picture with its marks, by item and comment, and removed when the note is settled", async () => {
    const src = path.join(store, "frame.png")
    writeFileSync(src, encodePng(gray(640, 360)))
    const { path: file } = await noteFrame(src, { item: "i-1", comment: "cm-1", marks: [{ kind: "box", points: [[0.1, 0.2], [0.5, 0.8]] }], pin: [0.3, 0.5] })
    expect(file).toBe(path.join(store, "note-frames", "i-1--cm-1.png"))
    // at most 960 wide, never made larger than the picture
    const got = pngPixels(file)
    expect(got.w).toBe(640)
    expect(near(at(got, Math.round(got.w * 0.1), Math.round(got.h * 0.5)), INK, 12)).toBe(true)
    expect(forgetNoteFrames([{ item: "i-1", comment: "cm-1" }, { item: "i-1", comment: "cm-2" }])).toEqual({ removed: 1 })
    expect(existsSync(file)).toBe(false)
  })

  test("a picture that isn't there, or a note with no comment, is refused", async () => {
    await expect(noteFrame(path.join(store, "none.png"), { item: "i-1", comment: "cm-1" })).rejects.toThrow(/no picture/)
    await expect(noteFrame(path.join(store, "frame.png"), { item: "", comment: "cm-1" })).rejects.toThrow(/whose note/)
  })
})
