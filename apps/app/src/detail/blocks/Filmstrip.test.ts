import { describe, expect, it } from "vitest"
import { setLevel } from "@/ui/Volume"
import { barsOf, tileFill, tilesAcross } from "../strip/geometry"

describe("a render's filmstrip", () => {
  it("shows, in each box across it, the frame nearest the box's middle", () => {
    expect(tilesAcross(60, 4)).toEqual([7, 22, 37, 52])
    expect(tilesAcross(3, 6)).toEqual([0, 0, 1, 1, 2, 2])
    expect(tilesAcross(10, 0)).toEqual([5])
  })
  it("places a sheet's tile by percentages, so it fills a box of any size", () => {
    const t = { url: "/media/renders/a.thumbs.jpg", count: 60, w: 128, h: 72, cols: 10 }
    expect(tileFill(t, 0)).toMatchObject({ backgroundSize: "1000% 600%", backgroundPosition: "0% 0%" })
    expect(tileFill(t, 59)).toMatchObject({ backgroundPosition: "100% 100%" })
    expect(tileFill({ ...t, count: 4, cols: undefined }, 2)).toMatchObject({ backgroundSize: "400% 100%", backgroundPosition: "66.66666666666666% 0%" })
  })
  it("draws the sound as the loudest of each bar's share, so a short hit still shows", () => {
    const peaks = Array.from({ length: 100 }, (_, i) => (i === 37 ? 0.9 : 0.1))
    const bars = barsOf(peaks, 10)
    expect(bars).toHaveLength(10)
    expect(bars[3]).toBe(0.9)
    expect(bars[4]).toBe(0.1)
    expect(barsOf([], 10)).toEqual([])
    expect(barsOf([0.5, 0.2], 4)).toEqual([0.5, 0.5, 0.2, 0.2])
  })
})

describe("a player's loudness", () => {
  it("sets the level and mute on the element; held keeps one silent whatever the level", () => {
    const el = { volume: 1, muted: true } as HTMLMediaElement
    setLevel(el, { volume: 0.4, muted: false })
    expect(el).toMatchObject({ volume: 0.4, muted: false })
    setLevel(el, { volume: 0.4, muted: false }, true)
    expect(el.muted).toBe(true)
    setLevel(null, { volume: 1, muted: false })
  })
})
