import { describe, expect, it } from "vitest"
import { checksFor, cropBox, worst } from "./guidelines"
import type { Busy } from "./frames"

// A frame map with busy cells only where `hot` says (fractions of the frame).
function busy(hot: (x: number, y: number) => boolean): Busy {
  const cols = 18, rows = 32, cells = new Float32Array(cols * rows)
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) cells[y * cols + x] = hot((x + 0.5) / cols, (y + 0.5) / rows) ? 1 : 0
  return { cols, rows, cells }
}
const clean = busy((x, y) => x > 0.2 && x < 0.8 && y > 0.35 && y < 0.6)
const get = (cs: ReturnType<typeof checksFor>, id: string) => cs.find((c) => c.id === id)

describe("publish checks", () => {
  it("passes a clean vertical TikTok", () => {
    const cs = checksFor("tiktok", "TikTok", undefined, { duration: 30, aspect: 9 / 16, busy: clean }, "spring reel #raea")
    expect(worst(cs)).toBe("pass")
  })

  it("warns when text sits in the caption area of a Reel", () => {
    const lowerThird = busy((_, y) => y > 0.75)
    const cs = checksFor("instagram", "Instagram", undefined, { duration: 30, aspect: 9 / 16, busy: lowerThird }, "")
    expect(get(cs, "safe")?.state).toBe("warn")
    expect(get(cs, "safe")?.detail).toContain("caption area")
  })

  it("says detail is lost when a wide video is cropped to 9:16", () => {
    const edges = busy((x) => x < 0.15 || x > 0.85)
    const cs = checksFor("tiktok", "TikTok", undefined, { duration: 30, aspect: 16 / 9, busy: edges }, "")
    expect(get(cs, "aspect")?.state).toBe("warn")
    expect(get(cs, "crop")?.state).toBe("warn")
  })

  it("fails what the network refuses: too long, caption over, too many hashtags", () => {
    expect(get(checksFor("x", "X", undefined, { duration: 200, aspect: 16 / 9 }, ""), "length")?.state).toBe("fail")
    expect(get(checksFor("threads", "Threads", undefined, { duration: 10, aspect: 1 }, "a".repeat(501)), "caption")?.state).toBe("fail")
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ")
    expect(get(checksFor("instagram", "Instagram", undefined, { duration: 10, aspect: 9 / 16 }, tags), "tags")?.state).toBe("fail")
  })

  it("follows Threads' one topic tag and dead links on TikTok", () => {
    expect(get(checksFor("threads", "Threads", undefined, { duration: 10, aspect: 1 }, "#a #b"), "tags")?.state).toBe("warn")
    expect(get(checksFor("tiktok", "TikTok", undefined, { duration: 10, aspect: 9 / 16 }, "see https://raea.io"), "links")?.state).toBe("warn")
  })

  it("counts Bluesky's caption in graphemes", () => {
    const flags = "🇺🇸".repeat(300)
    expect(get(checksFor("bluesky", "Bluesky", undefined, { duration: 10, aspect: 1 }, flags), "caption")?.state).toBe("pass")
  })

  it("takes raea-api's limits when they're tighter", () => {
    const cs = checksFor("youtube", "YouTube", { caption: 100, aspects: [], fields: [] }, { duration: 10, aspect: 16 / 9 }, "a".repeat(120))
    expect(get(cs, "caption")?.state).toBe("fail")
  })

  it("keeps the centre of the frame in a crop", () => {
    const b = cropBox(16 / 9, 9 / 16)
    expect(b.x0).toBeCloseTo(0.3418, 3)
    expect(b.x1).toBeCloseTo(0.6582, 3)
  })
})
