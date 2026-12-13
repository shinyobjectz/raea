import { expect, test } from "vitest"
import type { Clip } from "./sdk"
import { type Steady, sourceSeconds, steadyStyle } from "./steady"

// A clip held steady (raea docs/timeline.feature TL7k): the move worn at each frame is its source frame's.

// a source at 60 fps read from its frame 120 (2 s in): each frame's move says which frame it is
const st: Steady = { level: "recommended", fps: 60, from: 120, zoom: 1.05, at: Array.from({ length: 240 }, (_, i) => [i / 1000, -i / 2000, i / 100] as [number, number, number]) }
const clip = (more: Partial<Clip> = {}): Clip => ({ id: "c", kind: "video", start: 100, length: 60, in: 75, ...more })

test("a frame of the clip is its source's, in its source's own rate", () => {
  // 30 fps timeline: frame 75 is 2.5 s, its source frame 150 at 60 fps, the 30th read
  expect(sourceSeconds(clip(), 0, 30)).toBe(2.5)
  expect(steadyStyle(clip(), 0, 30, st)).toBe("scale(1.05) translate(3%, -1.5%) rotate(0.3deg)")
  // ten frames on at twice the speed: 20 source frames at 30 fps, 40 at 60
  expect(steadyStyle(clip({ speed: 2 }), 10, 30, st)).toBe("scale(1.05) translate(7%, -3.5%) rotate(0.7deg)")
})

test("played backward, from the end of what it shows", () => {
  // 60 frames shown from 75: frame 0 backward is source frame 134 at 30 fps, 268 at 60, the 148th read
  expect(steadyStyle(clip({ reverse: true }), 0, 30, st)).toBe("scale(1.05) translate(14.8%, -7.4%) rotate(1.48deg)")
})

test("past what was read, the nearest frame's move; none read, nothing", () => {
  expect(steadyStyle(clip({ in: 0 }), 0, 30, st)).toBe("scale(1.05) translate(0%, 0%) rotate(0deg)")
  expect(steadyStyle(clip({ in: 1000 }), 0, 30, st)).toBe("scale(1.05) translate(23.9%, -11.95%) rotate(2.39deg)")
  expect(steadyStyle(clip(), 0, 30, undefined)).toBe("")
  expect(steadyStyle(clip(), 0, 30, { ...st, at: [] })).toBe("")
})
