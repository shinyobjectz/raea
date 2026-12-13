import { describe, expect, it } from "vitest"
import { grid, order, readyFrom } from "./sceneFrames"

// A scene's frames drawn ahead (raea docs/timeline.feature TL10f): the fixed ranges they are drawn in, and which go first.
describe("a scene's ranges", () => {
  it("are three seconds each on a fixed grid, a short end going with the range before", () => {
    expect(grid(300, 30)).toEqual([[0, 90], [90, 180], [180, 270], [270, 300]])
    expect(grid(91, 30)).toEqual([[0, 91]])
    expect(grid(200, 30)).toEqual([[0, 90], [90, 200]])
    expect(grid(40, 30)).toEqual([[0, 40]])
    expect(grid(0, 30)).toEqual([])
  })

  it("are drawn from the one the playhead is in, on to the end, then what is behind", () => {
    expect(order(grid(300, 30), 100)).toEqual([[90, 180], [180, 270], [270, 300], [0, 90]])
    expect(order(grid(300, 30), 0)).toEqual(grid(300, 30))
  })
})

// What play may run before it holds on "Buffering" (TL10d): the frames kept from the playhead on, with no gap.
describe("what is ready to play from a frame", () => {
  const d = (a: number, b: number) => ({ media: `r${a}.mp4`, a, b })
  it("runs on through ranges that meet, and stops at the first gap", () => {
    expect(readyFrom([d(0, 90), d(90, 180)], 30, 300)).toBe(150)
    expect(readyFrom([d(0, 90), d(180, 270)], 60, 300)).toBe(30)
    expect(readyFrom([d(90, 180)], 30, 300)).toBe(0)
  })
  it("goes round the end to the start, as the stage loops, and never past the whole scene", () => {
    expect(readyFrom([d(0, 90), d(270, 300)], 280, 300)).toBe(110)
    expect(readyFrom([d(0, 90), d(90, 180), d(180, 270), d(270, 300)], 45, 300)).toBe(300)
  })
})
