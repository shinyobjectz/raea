import { describe, expect, it } from "vitest"
import { edgeDrag, endDrag, pageTo, partway, reveal, thumbOf, tracksHeight, wheelPlan, zoomFactor } from "./navigate"

describe("thumbOf", () => {
  it("is the whole bar at fit", () => {
    expect(thumbOf({ left: 0, wide: 1000, shows: 1000 }, 500)).toEqual({ x: 0, w: 500 })
  })
  it("is the part that shows, where it is", () => {
    expect(thumbOf({ left: 1000, wide: 3000, shows: 1000 }, 600)).toEqual({ x: 200, w: 200 })
  })
  it("is never too thin to hold, and stays inside the bar", () => {
    const t = thumbOf({ left: 99_000, wide: 100_000, shows: 1000 }, 500)
    expect(t.w).toBe(10)
    expect(t.x + t.w).toBeLessThanOrEqual(500)
  })
})

describe("endDrag", () => {
  // a 1000-frame film fitted: 1 px a frame on a 1000 px strip, the bar 500 px
  const fitted = { left: 0, wide: 1000, shows: 1000 }
  it("the right end dragged to half the bar about doubles the zoom, the left edge's frame held", () => {
    const z = endDrag(fitted, 1, 500, "end", -250, 1, 24)
    expect(z.ppf).toBeCloseTo(2, 5)
    expect(z.left).toBe(0)
  })
  it("the left end dragged in holds the right edge's frame", () => {
    const z = endDrag(fitted, 1, 500, "start", 250, 1, 24)
    expect(z.ppf).toBeCloseTo(2, 5)
    // the frame at the right edge (1000) is still at the right edge
    expect((z.left + 1000) / z.ppf).toBeCloseTo(1000, 5)
  })
  it("stays within fit and the most zoom", () => {
    expect(endDrag(fitted, 1, 500, "end", 400, 1, 24).ppf).toBe(1)
    expect(endDrag(fitted, 1, 500, "end", -499.9, 1, 24).ppf).toBe(24)
  })
})

describe("pageTo", () => {
  it("leaves the view alone while the playhead plays inside it", () => {
    expect(pageTo(500, 0, 1000)).toBeUndefined()
    expect(pageTo(976, 0, 1000)).toBeUndefined()
  })
  it("turns the page once it passes the right edge (less a margin), to 10% in", () => {
    expect(pageTo(977, 0, 1000)).toBe(877)
    expect(pageTo(2500, 1000, 1000)).toBe(2400)
  })
  it("turns back when it is left of the view", () => {
    expect(pageTo(50, 1000, 1000)).toBe(0)
  })
})

describe("reveal", () => {
  it("leaves a frame in view alone", () => {
    expect(reveal(500, 0, 1000)).toBeUndefined()
  })
  it("brings one past the right edge 25% in from it, and one before the left edge 25% in from that", () => {
    expect(reveal(3000, 0, 1000)).toBe(2250)
    expect(reveal(1000, 2000, 1000)).toBe(750)
    expect(reveal(100, 2000, 1000)).toBe(0)
  })
})

describe("wheelPlan", () => {
  const both = { time: true, tracks: true }
  const timeOnly = { time: true, tracks: false }
  const none = { time: false, tracks: false }
  it("scrolls the tracks with a plain wheel when they are more than their room, else through time", () => {
    expect(wheelPlan({ deltaX: 0, deltaY: 120 }, both)).toEqual({ do: "tracks", by: 120 })
    expect(wheelPlan({ deltaX: 0, deltaY: 120 }, timeOnly)).toEqual({ do: "time", by: 120 })
  })
  it("scrolls through time with a sideways swipe", () => {
    expect(wheelPlan({ deltaX: -80, deltaY: 10 }, both)).toEqual({ do: "time", by: -80 })
  })
  it("scrolls through time with Shift or Option, from whichever delta the wheel gave", () => {
    expect(wheelPlan({ deltaX: 0, deltaY: 50, shiftKey: true }, both)).toEqual({ do: "time", by: 50 })
    expect(wheelPlan({ deltaX: 70, deltaY: 0, shiftKey: true }, both)).toEqual({ do: "time", by: 70 })
    expect(wheelPlan({ deltaX: 0, deltaY: 50, altKey: true }, both)).toEqual({ do: "time", by: 50 })
  })
  it("zooms with Ctrl (a trackpad's pinch) or Cmd, in or out by the wheel's way", () => {
    const pinch = wheelPlan({ deltaX: 0, deltaY: -100, ctrlKey: true }, none)
    expect(pinch.do).toBe("zoom")
    expect(pinch.do === "zoom" && pinch.factor).toBeGreaterThan(1)
    const out = wheelPlan({ deltaX: 0, deltaY: 100, metaKey: true }, none)
    expect(out.do === "zoom" && out.factor).toBeLessThan(1)
  })
  it("leaves the wheel alone when there is nothing to scroll", () => {
    expect(wheelPlan({ deltaX: 0, deltaY: 120 }, none)).toEqual({ do: "none" })
    expect(wheelPlan({ deltaX: 90, deltaY: 0 }, { time: false, tracks: true })).toEqual({ do: "none" })
    expect(wheelPlan({ deltaX: 0, deltaY: 0 }, both)).toEqual({ do: "none" })
  })
  it("reads lines as 16 px", () => {
    expect(wheelPlan({ deltaX: 0, deltaY: 3, deltaMode: 1 }, timeOnly)).toEqual({ do: "time", by: 48 })
  })
})

describe("zoomFactor", () => {
  it("is smooth, and a burst of small deltas composes to what one big one would", () => {
    expect(zoomFactor(100)).toBeCloseTo(0.7788, 3)
    let k = 1
    for (let i = 0; i < 20; i++) k *= zoomFactor(-5)
    expect(k).toBeCloseTo(1.284, 2)
    expect(k).toBeLessThan(1.15 ** 20)
  })
  it("never more than twice or half in one event", () => {
    expect(zoomFactor(-10000)).toBe(2)
    expect(zoomFactor(10000)).toBe(0.5)
  })
})

describe("edgeDrag", () => {
  it("moves the panel's height with the edge, within 40 px and the most", () => {
    expect(edgeDrag(120, 40, 504)).toBe(160)
    expect(edgeDrag(120, -60, 504)).toBe(60)
    expect(edgeDrag(120, 1000, 504)).toBe(504)
    expect(edgeDrag(120, -90, 504)).toBe(40)
  })
  it("collapses at exactly 24 px under the least height, whatever the panel held", () => {
    expect(edgeDrag(40, -23, 504)).toBe(40)
    expect(edgeDrag(40, -24, 504)).toBe("collapse")
    expect(edgeDrag(300, -284, 504)).toBe("collapse")
    expect(edgeDrag(300, -283, 504)).toBe(40)
  })
})

describe("tracksHeight", () => {
  it("is the tracks' own height when they are few", () => {
    expect(tracksHeight({ content: 120, vh: 720 })).toBe(120)
  })
  it("takes at most 45% of the window on its own: 324 px at 1280x720", () => {
    expect(tracksHeight({ content: 20 * 40, vh: 720 })).toBe(324)
  })
  it("keeps a height the person dragged to, within 40 px and 70% of the window", () => {
    expect(tracksHeight({ content: 80, saved: 200, vh: 720 })).toBe(200)
    expect(tracksHeight({ content: 80, saved: 10, vh: 720 })).toBe(40)
    expect(tracksHeight({ content: 80, saved: 900, vh: 720 })).toBe(504)
  })
  it("is never under 40 px, even for one thin track", () => {
    expect(tracksHeight({ content: 18, vh: 720 })).toBe(40)
  })
  it("is 0 collapsed", () => {
    expect(tracksHeight({ content: 800, saved: 300, vh: 720, collapsed: true })).toBe(0)
  })
  it("ends halfway through a row when the tracks are more than the room, so the cut row says there are more", () => {
    expect(tracksHeight({ content: 20 * 40, vh: 720, rows: Array(20).fill(40) })).toBe(300)
    // (a tall row: half of it, at 900 high where the room is 405)
    expect(tracksHeight({ content: 40 * 7 + 160 + 40, vh: 900, rows: [...Array(7).fill(40), 160, 40] })).toBe(280 + 80)
  })
  it("isn't cut when the tracks fit, nor when the person set the height", () => {
    expect(tracksHeight({ content: 120, vh: 720, rows: [40, 40, 40] })).toBe(120)
    expect(tracksHeight({ content: 800, saved: 324, vh: 720, rows: Array(20).fill(40) })).toBe(324)
  })
})

describe("partway", () => {
  it("is whole rows and half the next, at or under the cap", () => {
    expect(partway([40, 40, 40, 40], 100)).toBe(100)
    expect(partway([40, 40, 40, 40], 99)).toBe(60)
  })
  it("is the cap when not even half the first row fits", () => {
    expect(partway([400], 100)).toBe(100)
  })
})
