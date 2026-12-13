import { describe, expect, it } from "vitest"
import { fitOf, frontBoxOf, FRONT } from "./emoji3dFit"

const area = (b: [number, number, number, number], k: number) => Math.sqrt((b[2] - b[0]) * (b[3] - b[1])) * k

describe("a 3D emoji's size from its front frame", () => {
  it("draws the puzzle piece and the controller at about the same size (Shane 11-15)", () => {
    const puzzle = FRONT["1f9e9"], pad = FRONT["1f3ae"]
    const a = area(puzzle, fitOf(puzzle).k), b = area(pad, fitOf(pad).k)
    expect(Math.abs(a - b)).toBeLessThan(0.01)
    // the square one shrinks, the wide one barely moves
    expect(fitOf(puzzle).k).toBeLessThan(0.85)
    expect(fitOf(pad).k).toBeGreaterThan(0.95)
  })
  it("keeps a tall thin one's long side inside its tile", () => {
    const person = FRONT["1f9cd"]
    const { k } = fitOf(person)
    expect((person[3] - person[1]) * k).toBeLessThanOrEqual(0.94 + 1e-9)
  })
  it("centres the front frame", () => {
    const { k, dx, dy } = fitOf([0.2, 0.3, 0.6, 0.9])
    expect(0.5 + (0.4 - 0.5) * k + dx).toBeCloseTo(0.5)
    expect(0.5 + (0.6 - 0.5) * k + dy).toBeCloseTo(0.5)
  })
  it("leaves an emoji with no box as drawn", () => {
    expect(fitOf(undefined)).toEqual({ k: 1, dx: 0, dy: 0 })
    expect(fitOf([0.5, 0.5, 0.5, 0.5])).toEqual({ k: 1, dx: 0, dy: 0 })
  })
  it("reads only a sound front_box from the index", () => {
    expect(frontBoxOf({ front_box: [0.1, 0.2, 0.9, 0.8] })).toEqual([0.1, 0.2, 0.9, 0.8])
    expect(frontBoxOf({ front_box: [0.9, 0.2, 0.1, 0.8] })).toBeUndefined()
    expect(frontBoxOf({ front_box: "0,0,1,1" })).toBeUndefined()
    expect(frontBoxOf(null)).toBeUndefined()
  })
})
