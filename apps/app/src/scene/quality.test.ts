import { describe, expect, test } from "vitest"
import { autoScale, behind, lower, sized } from "./quality"

describe("how big the stage draws a scene", () => {
  test("Auto is full size until memory is short or the scene falls behind", () => {
    expect(autoScale("ok", 1)).toBe(1)
    expect(autoScale("warn", 1)).toBe(0.5)
    expect(autoScale("critical", 1)).toBe(0.25)
    // the smaller of the two reasons
    expect(autoScale("ok", 0.5)).toBe(0.5)
    expect(autoScale("warn", 0.25)).toBe(0.25)
  })
  test("a second of play is behind under half its frames; a jump back says nothing", () => {
    expect(behind(10, 1, 30)).toBe(true)
    expect(behind(20, 1, 30)).toBe(false)
    expect(behind(-80, 1, 30)).toBe(false)
    expect(behind(1, 0.1, 30)).toBe(false)
  })
  test("steps go full, half, a quarter, and stop", () => {
    expect([lower(1), lower(0.5), lower(0.25)]).toEqual([0.5, 0.25, 0.25])
  })
  test("a smaller picture keeps its shape, in whole even pixels", () => {
    expect(sized([1920, 1080], 1)).toEqual([1920, 1080])
    expect(sized([1920, 1080], 0.5)).toEqual([960, 540])
    expect(sized([1280, 720], 0.25)).toEqual([320, 180])
    expect(sized([1001, 563], 0.5)).toEqual([500, 282])
  })
})
