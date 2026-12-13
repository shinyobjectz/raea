import { describe, expect, test } from "vitest"
import { armature, contained, gutter, MARGIN, MIN_ROOM, nearest, onStage, partial, placeTags, stack, TAG_GAP, TAG_H, under, type Rect } from "./callouts"

// a 1000 x 600 stage, the picture in the middle with 200 px each side
const W = 1000
const H = 600
const pic: Rect = { x: 200, y: 100, w: 600, h: 400 }

describe("tags beside the picture (raea docs/callouts.feature CO3a)", () => {
  test("each on the side nearer its place, never over the picture", () => {
    const three = [onStage([0, 0, 1 / 3, 1], pic), onStage([1 / 3, 0, 2 / 3, 1], pic), onStage([2 / 3, 0, 1, 1], pic)]
    const p = placeTags(three, pic, W, H)
    expect(p.map((x) => x?.side)).toEqual(["left", "right", "right"])
    // left tags end before the picture, right tags start after it
    expect(p[0]!.edge).toBe(pic.x - MARGIN)
    expect(p[1]!.edge).toBe(pic.x + pic.w + MARGIN)
  })

  test("in their places' order from the top, apart from each other", () => {
    const rows = [0.8, 0.1, 0.12, 0.5].map((y) => onStage([0.1, y, 0.2, y + 0.02], pic))
    const p = placeTags(rows, pic, W, H)
    const tops = p.map((x) => x!.top)
    // place order top to bottom: 1, 2, 3, 0
    expect(tops[1]).toBeLessThan(tops[2])
    expect(tops[2]).toBeLessThan(tops[3])
    expect(tops[3]).toBeLessThan(tops[0])
    // the two near the top are pushed apart, each a tag and a gap below the last
    expect(tops[2] - tops[1]).toBeGreaterThanOrEqual(TAG_H + TAG_GAP)
  })

  test("a side without room sends its tags to the other, then below", () => {
    const wide: Rect = { x: 40, y: 100, w: 760, h: 400 }
    const p = placeTags([onStage([0, 0, 0.1, 0.1], wide)], wide, W, H)
    expect(p[0]!.side).toBe("right")
    const full: Rect = { x: 20, y: 50, w: 960, h: 400 }
    const q = placeTags([onStage([0, 0, 0.1, 0.1], full)], full, W, H)
    expect(q[0]!.side).toBe("below")
    expect(q[0]!.top).toBe(full.y + full.h + MARGIN)
  })

  test("the tools' dock on the left is kept clear", () => {
    const near: Rect = { x: 180, y: 100, w: 600, h: 400 }
    // 180 px beside the picture, but 64 of them the dock's: the left has 88, too little, so the tag goes right
    const p = placeTags([onStage([0, 0, 0.1, 0.1], near)], near, W, H, { left: 64, right: 0 })
    expect(p[0]!.side).toBe("right")
    expect(placeTags([onStage([0, 0, 0.1, 0.1], near)], near, W, H)[0]!.side).toBe("left")
  })

  test("a label with no place on the stage isn't placed", () => {
    expect(placeTags([null], pic, W, H)).toEqual([null])
  })

  test("zoomed past the stage, the tags stay on it", () => {
    const zoomed: Rect = { x: -400, y: -200, w: 1800, h: 1000 }
    const p = placeTags([onStage([0.1, 0.4, 0.2, 0.5], zoomed)], zoomed, W, H)
    // no room either side: below, at the stage's foot
    expect(p[0]!.side).toBe("below")
    expect(p[0]!.top).toBeLessThanOrEqual(H - MARGIN - TAG_H)
  })

  test("a column running off the foot moves up as far as its top allows", () => {
    const tops = stack([500, 560, 590], 600)
    expect(tops[2] + TAG_H).toBeLessThanOrEqual(600 - MARGIN)
    // moved up together: the spacing they had stays (the last two a tag and a gap apart, the first two as wanted)
    expect(tops[2] - tops[1]).toBe(TAG_H + TAG_GAP)
    expect(tops[1] - tops[0]).toBe(60)
    expect(stack([-40], 600)[0]).toBe(MARGIN)
  })

  test("the gutter kept for tags: room for a tag, at most 260", () => {
    expect(gutter(400)).toBe(MIN_ROOM + 2 * MARGIN)
    expect(gutter(1000)).toBe(200)
    expect(gutter(3000)).toBe(260)
  })
})

describe("the armature (CO4a)", () => {
  test("along the margin, a bend just outside the picture, then in to the place's nearest point", () => {
    const place = onStage([0.1, 0.2, 0.3, 0.4], pic)
    const [a, bend, end] = armature([pic.x - MARGIN, 160], "left", pic, place)
    expect(a).toEqual([pic.x - MARGIN, 160])
    expect(bend).toEqual([pic.x - 6, 160])
    expect(end).toEqual(nearest(place, bend))
    expect(end[0]).toBe(place[0])
  })

  test("from the right and from below", () => {
    const place = onStage([0.7, 0.5, 0.9, 0.6], pic)
    const [, bend, end] = armature([pic.x + pic.w + MARGIN, 300], "right", pic, place)
    expect(bend[0]).toBe(pic.x + pic.w + 6)
    expect(end).toEqual([place[2], 300])
    const [, b2, e2] = armature([400, pic.y + pic.h + MARGIN], "below", pic, place)
    expect(b2).toEqual([400, pic.y + pic.h + 6])
    expect(e2).toEqual([place[0], place[3]])
  })
})

describe("the armature drawn out (CO4a)", () => {
  test("the first part of the line by its length", () => {
    const pts: [number, number][] = [[0, 0], [30, 0], [30, 10]]
    expect(partial(pts, 0)).toEqual([[0, 0], [0, 0]])
    expect(partial(pts, 0.5)).toEqual([[0, 0], [20, 0]])
    expect(partial(pts, 0.875)).toEqual([[0, 0], [30, 0], [30, 5]])
    expect(partial(pts, 1)).toBe(pts)
  })
})

describe("the picture's rect and what's under the pointer", () => {
  test("an object-contain picture's rect", () => {
    expect(contained({ x: 0, y: 0, w: 1000, h: 500 }, 1)).toEqual({ x: 250, y: 0, w: 500, h: 500 })
    expect(contained({ x: 0, y: 0, w: 400, h: 800 }, 2)).toEqual({ x: 0, y: 300, w: 400, h: 200 })
  })

  test("the smallest box under the pointer, or a point within 10 px", () => {
    const big = onStage([0, 0, 1, 1], pic)
    const small = onStage([0.4, 0.4, 0.6, 0.6], pic)
    const pt = onStage([0.9, 0.9, 0.9, 0.9], pic)
    expect(under([500, 300], [big, small, pt])).toBe(1)
    expect(under([210, 110], [big, small, pt])).toBe(0)
    expect(under([pt[0] + 6, pt[1]], [small, pt])).toBe(1)
    expect(under([5, 5], [big, small])).toBe(-1)
  })
})
