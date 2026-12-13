import { describe, expect, test } from "vitest"
import { dragMask, FEATHER_RUN, GAP, handleAt, handlesOf } from "./maskDrag"
import { maskPlain, type Mask } from "./sdk"

// A mask's handles on the picture (raea docs/timeline.feature TL7i): where each is, and what a drag of it makes.

const [bw, bh] = [800, 450]
const rect: Required<Mask> = { ...maskPlain("rect", 1920, 1080), x: 0.4, y: 0.6, w: 0.3, h: 0.4, rotate: 30, feather: 0.25, round: 0.5 }

describe("handles", () => {
  test("each shape has CapCut's: a line turns and feathers, a band sizes its height, a rectangle rounds its corners", () => {
    expect(handlesOf("line")).toEqual(["move", "rotate", "feather"])
    expect(handlesOf("mirror")).toEqual(["move", "h", "rotate", "feather"])
    expect(handlesOf("circle")).toEqual(["move", "w", "h", "corner", "rotate", "feather"])
    expect(handlesOf("rect")).toContain("round")
    expect(handlesOf("star")).not.toContain("round")
  })

  test("they sit on the shape, turned with it: the turn handle under it, the feather out over it by its softness", () => {
    const flat = { ...rect, rotate: 0 }
    expect(handleAt(flat, "move", bw, bh)).toEqual({ x: 320, y: 270 })
    expect(handleAt(flat, "w", bw, bh)).toEqual({ x: 320 + 120, y: 270 })
    expect(handleAt(flat, "h", bw, bh)).toEqual({ x: 320, y: 270 + 90 })
    expect(handleAt(flat, "rotate", bw, bh)).toEqual({ x: 320, y: 270 + 90 + GAP })
    expect(handleAt(flat, "feather", bw, bh)).toEqual({ x: 320, y: 270 - 90 - GAP - 0.25 * FEATHER_RUN })
    // turned a quarter: the width's handle is below the centre
    const w = handleAt({ ...rect, rotate: 90 }, "w", bw, bh)
    expect(w.x).toBeCloseTo(320, 6)
    expect(w.y).toBeCloseTo(270 + 120, 6)
  })
})

describe("a drag", () => {
  const each = (["w", "h", "corner", "feather", "round"] as const).map((h) => [h] as const)
  test.each(each)("of the %s handle to where it is changes nothing; turned and moved, it lands on its own value", (h) => {
    const at = handleAt(rect, h, bw, bh)
    const same = dragMask(rect, h, at, at, bw, bh)
    for (const [k, v] of Object.entries(same)) expect(v).toBeCloseTo(rect[k as keyof Mask] as number, 3)
    // where the handle would be for another value of its own: the drag reads it back
    const want = { w: { w: 0.5 }, h: { h: 0.2 }, corner: { w: rect.w * 1.5, h: rect.h * 1.5 }, feather: { feather: 0.75 }, round: { round: 0.25 } }[h]
    const got = dragMask(rect, h, at, handleAt({ ...rect, ...want }, h, bw, bh), bw, bh)
    for (const [k, v] of Object.entries(want)) expect(got[k as keyof Mask]).toBeCloseTo(v, 2)
  })

  test("the round handle runs along the top edge from the corner; the feather's stops at none and all", () => {
    const flat = { ...rect, rotate: 0, round: 0 }
    const corner = handleAt(flat, "round", bw, bh)
    // a quarter of the shorter side's half along: a half round
    const half = (Math.min(0.3 * bw, 0.4 * bh) / 2) * 0.5
    expect(dragMask(flat, "round", corner, { x: corner.x + half, y: corner.y + 5 }, bw, bh).round).toBe(0.5)
    expect(dragMask(flat, "round", corner, { x: corner.x - 50, y: corner.y }, bw, bh).round).toBe(0)
    const f = handleAt(flat, "feather", bw, bh)
    expect(dragMask(flat, "feather", f, { x: f.x, y: f.y + 500 }, bw, bh).feather).toBe(0)
    expect(dragMask(flat, "feather", f, { x: f.x, y: f.y - 500 }, bw, bh).feather).toBe(1)
  })

  test("the shape moves by the drag, in shares of the box; the turn follows the pointer about its centre", () => {
    expect(dragMask(rect, "move", { x: 300, y: 200 }, { x: 380, y: 155 }, bw, bh)).toEqual({ x: 0.5, y: 0.5 })
    const flat = { ...rect, rotate: 0 }
    const r = handleAt(flat, "rotate", bw, bh)
    // from under the centre to its right: a quarter turn back
    expect(dragMask(flat, "rotate", r, { x: 320 + 100, y: 270 }, bw, bh)).toEqual({ rotate: -90 })
    // and on round past a half turn, said the short way
    expect(dragMask({ ...flat, rotate: 170 }, "rotate", { x: 420, y: 270 }, { x: 320, y: 370 }, bw, bh)).toEqual({ rotate: -100 })
  })
})
