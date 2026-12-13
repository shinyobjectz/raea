import { describe, expect, it } from "vitest"
import { retouchedNear } from "./RetouchOver"
import { inCopy, retouchedOf, retouchOf, retouchProps, retouchSaid } from "./retouching"
import type { Clip, Timeline } from "./sdk"

// A clip's Retouch as its props hold it (raea docs/timeline.feature TL7n).

const clip = (id: string, start: number, length: number, props?: Clip["props"]): Clip => ({ id, kind: "video", start, length, in: start, props })

describe("retouch props", () => {
  it("put on from the host's copy, the amounts read back, and taken off", () => {
    const on = retouchProps({ smooth: 0.4, brighten: 0, slim: 0.25, eyes: 1 }, { path: "media/retouch/a.mp4", from: 2, to: 4 })
    expect(on).toEqual({ retouchSmooth: 0.4, retouchBrighten: 0, retouchSlim: 0.25, retouchEyes: 1, retouched: "media/retouch/a.mp4", retouchFrom: 2, retouchTo: 4 })
    expect(retouchOf(on)).toEqual({ smooth: 0.4, brighten: 0, slim: 0.25, eyes: 1 })
    expect(retouchedOf(clip("a", 0, 30, on))).toEqual({ path: "media/retouch/a.mp4", from: 2, to: 4 })
    const off = retouchProps(undefined)
    expect(retouchOf(off)).toEqual({ smooth: 0, brighten: 0, slim: 0, eyes: 0 })
    expect(retouchedOf(clip("a", 0, 30, off))).toBe(undefined)
    expect(retouchOf({ retouchSmooth: 3, retouchSlim: "x" })).toEqual({ smooth: 1, brighten: 0, slim: 0, eyes: 0 })
  })

  it("the copy holds the part it was made of: a clip trimmed wider since shows its file outside it", () => {
    const r = { from: 2, to: 4 }
    expect(inCopy(r, 2, 30)).toBe(0)
    expect(inCopy(r, 3.25, 30)).toBeCloseTo(1.25, 6)
    expect(inCopy(r, 1.99, 30)).toBe(0)
    expect(inCopy(r, 1.9, 30)).toBe(null)
    expect(inCopy(r, 4.1, 30)).toBe(null)
  })

  it("the main track's retouched clips on now, and one coming on within a second, are near", () => {
    const on = retouchProps({ smooth: 0.5, brighten: 0, slim: 0, eyes: 0 }, { path: "media/retouch/a.mp4", from: 0, to: 1 })
    const t: Timeline = { fps: 30, length: 300, tracks: [{ id: "m", kind: "main", clips: [clip("a", 0, 60), clip("b", 60, 60, on), clip("c", 120, 60, on)] }], transitions: [] } as unknown as Timeline
    expect(retouchedNear(t, 10, 30).map((c) => c.id)).toEqual([])
    expect(retouchedNear(t, 35, 30).map((c) => c.id)).toEqual(["b"])
    expect(retouchedNear(t, 100, 30).map((c) => c.id)).toEqual(["b", "c"])
    expect(retouchedNear(t, 130, 30).map((c) => c.id)).toEqual(["c"])
  })

  it("said for the agent: a film's part, or a composition's <Video> playing a copy of its whole file (over its steadied copy)", () => {
    const want = { smooth: 0.4, brighten: 0, slim: 0, eyes: 0.25 }
    expect(retouchSaid(retouchProps(want, { path: "media/retouch/a.mp4", from: 2, to: 4 }))).toContain("the part of its file from 2.00 s to 4.00 s")
    const own = { file: "clips/take.mp4", ...retouchProps(want, { path: "retouch/take-0123456789.mp4", from: 0, to: 0 }) }
    expect(retouchSaid(own)).toBe("retouched (CapCut's Retouch): smooth 40, bigger eyes 25 (of 100); its <Video> now plays retouch/take-0123456789.mp4, a copy of clips/take.mp4 with each frame's faces found by Apple's Vision and retouched by Core Image, the whole file with its own sound (its src says so with data-retouch-of and the amounts)")
    expect(retouchSaid({ ...own, steadied: "steady/take-most-0123456789.mp4" })).toContain("a copy of its steadied copy steady/take-most-0123456789.mp4 with")
    expect(retouchSaid({ file: "clips/take.mp4", ...retouchProps(undefined) })).toBe("not retouched, its faces as shot")
  })
})
