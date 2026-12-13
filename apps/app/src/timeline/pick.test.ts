import { describe, expect, test } from "vitest"
import { styleOf, withAnim, PLAIN } from "./look"
import { pictureShare, transformMatrix } from "./pick"

// Where a press lands on a placed picture (raea docs/timeline.feature TL7h): the key's colour is read there.

const box = { left: 100, top: 50, w: 800, h: 450 }
const natural = { w: 1920, h: 1080 }
const near = (a: { x: number; y: number } | undefined, x: number, y: number) => {
  expect(a).toBeDefined()
  expect(a!.x).toBeCloseTo(x, 4)
  expect(a!.y).toBeCloseTo(y, 4)
}

describe("transformMatrix", () => {
  test("reads the timeline's own functions, percentages of the box, in order", () => {
    expect(transformMatrix("", 800, 450)).toEqual([1, 0, 0, 1, 0, 0])
    expect(transformMatrix("translate(10%, -20%)", 800, 450)).toEqual([1, 0, 0, 1, 80, -90])
    expect(transformMatrix("translateX(12px) translateY(5%)", 800, 450)).toEqual([1, 0, 0, 1, 12, 22.5])
    expect(transformMatrix("scale(-2, 2)", 800, 450)).toEqual([-2, 0, 0, 2, 0, 0])
    const r = transformMatrix("rotate(90deg)", 800, 450)
    expect(r.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 1, -1, 0, 0, 0])
    // a translate after a scale is scaled: as CSS composes them
    expect(transformMatrix("scale(2) translate(10px, 0px)", 800, 450)).toEqual([2, 0, 0, 2, 20, 0])
    expect(transformMatrix("matrix(1, 0, 0, 1, 5, 6) skew(10deg)", 800, 450)).toEqual([1, 0, 0, 1, 5, 6])
  })
})

describe("pictureShare", () => {
  test("a plain picture filling its box: the press's share of it", () => {
    near(pictureShare({ x: 100 + 800 * 0.3, y: 50 + 450 * 0.6 }, box, "", natural), 0.3, 0.6)
    expect(pictureShare({ x: 99, y: 100 }, box, "", natural)).toBeUndefined()
  })

  test("a picture contained in a wider box: the bars at its sides are off it", () => {
    const wide = { left: 0, top: 0, w: 1000, h: 450 }
    // 800 wide inside 1000: bars of 100 each side
    near(pictureShare({ x: 100 + 800 * 0.25, y: 225 }, wide, "", natural), 0.25, 0.5)
    expect(pictureShare({ x: 50, y: 225 }, wide, "", natural)).toBeUndefined()
  })

  test("placed by the timeline's style: moved, scaled, mirrored and turned, the press undone through all of them", () => {
    const size = { w: 1920, h: 1080 }
    // moved right a quarter of the film and doubled: the box's centre shows the picture's left quarter-way point
    const moved = styleOf({ ...PLAIN, x: 480, scale: 2 }, size).transform
    near(pictureShare({ x: 500 + 200, y: 275 }, box, moved, natural), 0.5, 0.5)
    near(pictureShare({ x: 500, y: 275 }, box, moved, natural), 0.375, 0.5)
    // mirrored: a press left of the centre is right on the picture
    const mirrored = styleOf({ ...PLAIN, mirror: true }, size).transform
    near(pictureShare({ x: 500 - 200, y: 275 }, box, mirrored, natural), 0.75, 0.5)
    // turned a quarter: a press below the centre is on the picture's right of its middle
    const turned = styleOf({ ...PLAIN, rotate: 90 }, size).transform
    near(pictureShare({ x: 500, y: 275 + 100 }, box, turned, natural), 0.625, 0.5)
    // and an In's move outside the placement, as the player puts it
    const coming = withAnim(styleOf({ ...PLAIN, scale: 0.5 }, size), { transform: "translateX(25%)" }).transform
    near(pictureShare({ x: 500 + 200, y: 275 }, box, coming, natural), 0.5, 0.5)
  })
})
