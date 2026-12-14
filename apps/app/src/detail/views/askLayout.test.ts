import { describe, expect, it } from "vitest"
import type { Question } from "@/model/types"
import { askView, BAR, canvasOf, cardSize, openingView, PER_LINE, piecesOf } from "./askLayout"

const still = (name: string) => ({ kind: "still" as const, media: `renders/${name}.png`, name })
const frames = (n: number): Question => ({
  key: "open",
  ask: "Which frame opens the film?",
  guess: "F1",
  options: Array.from({ length: n }, (_, i) => `F${i + 1}`),
  images: Object.fromEntries(Array.from({ length: n }, (_, i) => [`F${i + 1}`, `renders/f${i + 1}.png`])),
})

describe("an ask's canvas", () => {
  it("shows a question's own preview first, then each option with something to see", () => {
    const q: Question = { key: "cut", ask: "Does the cut work?", guess: "Yes", options: ["Yes", "Tighter"], preview: { kind: "video", media: "renders/cut.mp4", name: "cut.mp4" }, previews: { Tighter: still("tight") } }
    expect(piecesOf(q, 0).map((p) => [p.id, p.kind, p.option])).toEqual([
      ["cut:", "video", undefined],
      ["cut:Tighter", "still", "Tighter"],
    ])
  })

  it("wraps a long storyboard into lines, never overlapping, with the question over its cards", () => {
    const placed = canvasOf([frames(9), { key: "words", ask: "Anything else?", guess: "No", options: ["No"] }])
    const cards = placed.filter((p) => p.type === "piece")
    expect(cards).toHaveLength(9)
    expect(placed.filter((p) => p.type === "head").map((p) => p.id)).toEqual(["head:open"]) // nothing to see, no row
    expect(new Set(cards.map((c) => c.y)).size).toBe(Math.ceil(9 / PER_LINE))
    const head = placed[0]
    expect(head.y + head.h).toBeLessThanOrEqual(Math.min(...cards.map((c) => c.y)))
    expect(head.w).toBe(Math.max(...cards.map((c) => c.x + c.w)))
    for (const a of placed)
      for (const b of placed) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
  })

  it("sizes each card to its picture's own shape, never cropping it to 16:9 (Shane 11-10)", () => {
    // until a picture says its shape, 16:9
    expect(cardSize("still")).toEqual({ w: 360, h: BAR + 203 })
    // a 9:16 frame stands tall, its picture exactly the card under the bar
    const tall = cardSize("still", 9 / 16)
    expect(tall.h).toBeGreaterThan(tall.w)
    expect(tall.w / (tall.h - BAR)).toBeCloseTo(9 / 16, 1)
    const square = cardSize("still", 1)
    expect(square.w).toBe(square.h - BAR)
    // a video keeps its margin round the picture
    const reel = cardSize("video", 9 / 16)
    expect((reel.w - 16) / (reel.h - BAR - 16)).toBeCloseTo(9 / 16, 1)
    // mixed shapes in one row: still no overlaps, the row as tall as its tallest card
    const q = frames(3)
    const placed = canvasOf([q], { "open:F1": 9 / 16, "open:F2": 1, "open:F3": 21 / 9 })
    const cards = placed.filter((p) => p.type === "piece")
    expect(cards.map((c) => c.y)).toEqual([cards[0].y, cards[0].y, cards[0].y])
    for (const a of cards) for (const b of cards) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true)
    expect(cards[0].h).toBeGreaterThan(cards[2].h)
  })

  it("opens with its widest row across the canvas, never past full size", () => {
    const placed = canvasOf([frames(9)])
    const wide = Math.max(...placed.map((p) => p.x + p.w))
    const v = openingView(placed, 800)
    expect(v.zoom).toBeCloseTo((800 - 64) / wide)
    expect(v.x + wide * v.zoom).toBeLessThanOrEqual(800 - 31)
    expect(openingView(placed, 4000).zoom).toBe(1)
  })

  it("opens on the canvas once there are several pieces to look at", () => {
    expect(askView([frames(2)])).toBe("page")
    expect(askView([frames(4)])).toBe("canvas")
  })

  it("opens as the page when what there is to decide on is heard or read, however many", () => {
    const takes = { key: "voice", ask: "Which voice?", guess: "a", options: ["a", "b", "c", "d"], previews: Object.fromEntries(["a", "b", "c", "d"].map((n) => [n, { kind: "sound" as const, name: n, media: `${n}.m4a` }])) }
    expect(askView([takes])).toBe("page")
    // pictures among them: they compare side by side, on the canvas
    expect(askView([takes, frames(1)])).toBe("canvas")
  })
})
