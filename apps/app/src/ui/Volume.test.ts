import { describe, expect, it } from "vitest"
import { levelFromY, levelKey } from "./Volume"

describe("levelFromY", () => {
  it("is full at the top of the track, half in the middle and nothing at the bottom", () => {
    expect(levelFromY(100, 100, 84)).toBe(1)
    expect(levelFromY(142, 100, 84)).toBe(0.5)
    expect(levelFromY(184, 100, 84)).toBe(0)
  })
  it("keeps to the track past its ends, in twentieths", () => {
    expect(levelFromY(50, 100, 84)).toBe(1)
    expect(levelFromY(300, 100, 84)).toBe(0)
    expect(levelFromY(100 + 84 * 0.33, 100, 84)).toBe(0.65)
  })
})

describe("levelKey", () => {
  it("steps 5% by the arrows, 10% by the page keys, and goes to the ends by Home and End", () => {
    expect(levelKey("ArrowUp", 0.5)).toBe(0.55)
    expect(levelKey("ArrowRight", 0.5)).toBe(0.55)
    expect(levelKey("ArrowDown", 0.5)).toBe(0.45)
    expect(levelKey("ArrowLeft", 0.5)).toBe(0.45)
    expect(levelKey("PageUp", 0.5)).toBe(0.6)
    expect(levelKey("PageDown", 0.5)).toBe(0.4)
    expect(levelKey("Home", 0.5)).toBe(0)
    expect(levelKey("End", 0.5)).toBe(1)
  })
  it("stays within nothing and full", () => {
    expect(levelKey("ArrowUp", 1)).toBe(1)
    expect(levelKey("PageDown", 0.05)).toBe(0)
  })
  it("leaves other keys alone", () => {
    expect(levelKey(" ", 0.5)).toBeUndefined()
    expect(levelKey("Escape", 0.5)).toBeUndefined()
  })
})
