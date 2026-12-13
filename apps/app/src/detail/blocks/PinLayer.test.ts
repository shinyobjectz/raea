import { describe, expect, it } from "vitest"
import { pinAt, placeOf, wordsOf } from "./PinLayer"

const page = { w: 800, h: 2000 }
const line = (y: number, words: string) => ({ b: { x: 100, y, w: 600, h: 20 }, words })

describe("a note pinned to a document's words", () => {
  it("names the line clicked, in one line of at most 80 characters", () => {
    expect(wordsOf("  INT. OFFICE\n   — NIGHT ")).toBe("INT. OFFICE — NIGHT")
    expect(wordsOf("a".repeat(120))).toHaveLength(80)
  })
  it("keeps to its line when the page reflows, and finds it by its words when lines move", () => {
    const pin = pinAt(400, 510, page, { i: 3, b: { x: 100, y: 500, w: 600, h: 20 }, words: "We ship tonight." })
    expect(pin.part).toBe("We ship tonight.")
    expect(pin.layer?.key).toBe("text:3")
    // the same blocks, the page now narrower: the pin is still halfway along its line
    const narrow = { w: 400, h: 3000 }
    const blocks = [line(0, "A"), line(100, "B"), line(200, "C"), { b: { x: 50, y: 900, w: 300, h: 40 }, words: "We ship tonight." }]
    const at = placeOf(pin, blocks, narrow)
    expect(at.x).toBeCloseTo((50 + 0.5 * 300) / 400)
    expect(at.y).toBeCloseTo((900 + 0.5 * 40) / 3000)
    // a line added above it: found by its words
    const moved = placeOf(pin, [line(0, "new"), ...blocks], narrow)
    expect(moved.y).toBeCloseTo((900 + 0.5 * 40) / 3000)
  })
  it("stays where it was dropped when its words are gone, or when it was on no words", () => {
    const pin = pinAt(400, 510, page, { i: 0, b: { x: 100, y: 500, w: 600, h: 20 }, words: "Cut." })
    expect(placeOf(pin, [line(0, "Something else")], page)).toEqual({ x: 0.5, y: 0.255 })
    const loose = pinAt(200, 1000, page)
    expect(loose).toEqual({ kind: "place", x: 0.25, y: 0.5 })
    expect(placeOf(loose, [line(0, "A")], page)).toEqual({ x: 0.25, y: 0.5 })
  })
})
