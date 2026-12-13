import { describe, expect, it } from "vitest"
import { editSaid } from "./taste"

describe("a hand edit in words, for the taste loop", () => {
  it("says what was cut, moved and retuned, a move in the frame's terms", () => {
    expect(editSaid({ segments: [[0, 90], [120, 300]], fps: 30 }, 30)).toBe("By hand: cut the piece to 2 spans (0.0–3.0 s, 4.0–10.0 s).")
    expect(editSaid({ nudges: [{ text: "Render anything.", x: 0, y: -156, at: [0.43, 0.594, 0.14, 0.036] }], height: 1080 })).toBe(
      'By hand: moved the text "Render anything." 156 px up (its bottom edge from 63% to 49% of the frame\'s height, its top from 59% to 45%).',
    )
    expect(editSaid({ tune: { C_SPEED: 8 }, from: 180 })).toBe("By hand: retuned C_SPEED to 8 from frame 180.")
  })
})
