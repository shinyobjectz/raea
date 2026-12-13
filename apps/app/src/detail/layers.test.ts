// The player's reading of a render's layers (docs/review.feature R2d): picking, outlines, a layer's place, its path.
import { describe, expect, test } from "vitest"
import { decode, frameAt, lineageOf, outlinePath, pickAt, placeOf, shapeOf, valueAt, valuesOf, type LayerInfo, type LayersHeader } from "./layers"

const L = (name: string, parent: number | null, kind: LayerInfo["kind"] = "element"): LayerInfo => ({ key: name, kind, name, parent, loc: null, use: [], index: null, frames: [0, 0] })

describe("layers in the player", () => {
  // 4 x 3: a 2 x 2 block of layer 1 (value 2) in the middle-left, layer 2 (value 3) in the right column's top
  const m = decode([0, 1, 2, 2, 3, 1, 0, 1, 2, 2, 0, 5], 4, 3)

  test("runs decode row by row, and a point reads the layer drawn there", () => {
    expect([...m.px]).toEqual([0, 2, 2, 3, 0, 2, 2, 0, 0, 0, 0, 0])
    expect(valueAt(m, 0.3, 0.2)).toBe(2)
    expect(valueAt(m, 0.9, 0.1)).toBe(3)
    expect(valueAt(m, 0.9, 0.9)).toBe(0)
    // the very edge belongs to the last pixel, not past it
    expect(valueAt(m, 1, 1)).toBe(0)
  })

  test("an outline follows the layer's own pixels", () => {
    // the 2 x 2 block: top edge, bottom edge, left side, right side
    expect(outlinePath(m, new Set([2]))).toBe("M1 0H3M1 2H3M1 0V2M3 0V2")
  })

  test("a layer's place is its pixels' middle and box; not drawn, none", () => {
    expect(placeOf(m, new Set([2]))).toEqual({ cx: 0.5, cy: 1 / 3, box: [0.25, 0, 0.5, 2 / 3] })
    expect(placeOf(m, new Set([9]))).toBeNull()
  })

  test("a group covers every layer under it, and a layer's path runs from the root", () => {
    const layers = [L("Card", null, "group"), L("Title", 0, "text"), L("Sphere", null, "mesh"), L("Glyph", 1, "text")]
    expect([...valuesOf(layers, 0)].sort()).toEqual([1, 2, 4])
    expect([...valuesOf(layers, 2)]).toEqual([3])
    expect(lineageOf(layers, 3)).toEqual([0, 1, 3])
  })

  test("text is picked within two mask pixels, over what shows between its letters, and outlined by its box", () => {
    // 10 x 3: a page element (value 1) everywhere, two glyphs of a text layer (value 2) at x 2 and 5 on the middle row
    const px = Array<number>(30).fill(1)
    px[10 + 2] = 2
    px[10 + 5] = 2
    const t = { w: 10, h: 3, px: Uint16Array.from(px) }
    const layers = [L("Panel", null), L("Title", null, "text")]
    const at = (x: number, y: number) => pickAt(t, layers, (x + 0.5) / 10, (y + 0.5) / 3)
    expect(at(3, 1)).toBe(1) // between the letters: the text, not the panel behind
    expect(at(0, 1)).toBe(1) // two pixels from a glyph
    expect(at(0, 0)).toBe(0) // a corner away: past the circle
    expect(at(9, 0)).toBe(0) // too far from any glyph: the panel
    expect(pickAt(m, [L("a", null), L("b", null), L("c", null)], 0.9, 0.9)).toBeUndefined()
    // the box around both glyphs, a pixel out: x 1..7, y 0..3
    expect(shapeOf(t, layers, 1).d).toBe("M1 0H7V3H1Z")
    expect(shapeOf(t, layers, 0).d).toBe(outlinePath(t, new Set([1])))
  })

  test("a moment's frame", () => {
    const h = { fps: 30, frames: 90 } as LayersHeader
    expect(frameAt(h, 0)).toBe(0)
    expect(frameAt(h, 1)).toBe(30)
    expect(frameAt(h, 1 / 30)).toBe(1)
    expect(frameAt(h, 99)).toBe(89)
    // a render of chosen moments (--at 10,45,80): each mask is one of them
    const at = { fps: 30, frames: 3, at: [10, 45, 80] } as LayersHeader
    expect([0, 0.4, 1.5, 2, 2.7, 9].map((t) => frameAt(at, t))).toEqual([0, 0, 1, 1, 2, 2])
  })
})
