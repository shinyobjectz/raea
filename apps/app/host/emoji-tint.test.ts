import { expect, test } from "vitest"
import { bodyLab, hexLab, tint, toLab, toRgb } from "./emoji-tint"

const px = (...rgba: number[][]) => new Uint8Array(rgba.flat())
const hueOf = (r: number, g: number, b: number) => {
  const [, a, bb] = toLab(r / 255, g / 255, b / 255)
  return (Math.atan2(bb, a) * 180) / Math.PI
}

test("Lab there and back is the same colour", () => {
  for (const hex of ["#3a7bff", "#ffcc33", "#000000", "#ffffff", "#7f7f7f"]) {
    const [L, a, b] = hexLab(hex)
    const rgb = toRgb(L, a, b).map((v) => Math.round(v * 255))
    const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    rgb.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1))
  }
})

test("a tint moves the body to the colour and keeps the eyes, the whites and what's see-through", () => {
  // a yellow body pixel, a dark eye, a white, and a clear one: parts R body, G features, B whites
  const atlas = px([240, 190, 40, 255], [40, 30, 20, 255], [250, 250, 250, 255], [240, 190, 40, 0])
  const parts = px([255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 0, 0, 255])
  const before = [...atlas]
  tint(atlas, parts, hexLab("#3a7bff"))
  // the body is blue now: its hue near the target's
  const target = hueOf(0x3a, 0x7b, 0xff)
  expect(Math.abs(hueOf(atlas[0], atlas[1], atlas[2]) - target)).toBeLessThan(25)
  // the eye, the white and the clear pixel are as they were
  expect([...atlas.slice(4)]).toEqual(before.slice(4))
})

test("half body, half feature: half the move", () => {
  const atlas = px([240, 190, 40, 255], [240, 190, 40, 255])
  const parts = px([255, 0, 0, 255], [128, 127, 0, 255])
  tint(atlas, parts, hexLab("#3a7bff"), bodyLab(px([240, 190, 40, 255]), px([255, 0, 0, 255])))
  // the shared pixel sits between the moved body and the original yellow
  const full = hueOf(atlas[0], atlas[1], atlas[2])
  const half = hueOf(atlas[4], atlas[5], atlas[6])
  const yellow = hueOf(240, 190, 40)
  expect(Math.abs(half - yellow)).toBeGreaterThan(5)
  expect(Math.abs(half - full)).toBeGreaterThan(5)
})
