// A clip of one of the project's files draws its own stretch of the file (raea docs/timeline.feature TL1c).
import { describe, expect, it } from "vitest"
import { fileSpan } from "./filePeaks"
import type { Clip } from "./sdk"

// ten seconds of a file, ten values a second
const peaks = Array.from({ length: 100 }, (_, i) => i / 100)
const clip = (o: Partial<Clip>): Clip => ({ id: "a", kind: "audio", start: 300, length: 60, ...o })

describe("a file clip's stretch", () => {
  it("runs from how far into its file it starts, for its length", () => {
    // 2 s in, 2 s long, at 30 frames a second: 0.2 to 0.4 of a ten-second file, wherever it sits on the timeline
    expect(fileSpan(clip({ in: 60 }), 30, peaks)).toEqual({ from: 0.2, to: 0.4 })
    expect(fileSpan(clip({ in: 60, start: 0 }), 30, peaks)).toEqual({ from: 0.2, to: 0.4 })
  })
  it("starts at the file's start when it was never trimmed, and covers more of it played faster", () => {
    expect(fileSpan(clip({}), 30, peaks)).toEqual({ from: 0, to: 0.2 })
    expect(fileSpan(clip({ speed: 2 }), 30, peaks)).toEqual({ from: 0, to: 0.4 })
  })
})
