import { describe, expect, it } from "vitest"
import { onCard, pinAt, pinIsIn } from "./PinLayer"

describe("a pin on a canvas card", () => {
  it("keeps to its card and names it, with the words it's on", () => {
    const point = onCard(pinAt(50, 20, { w: 100, h: 100 }), "open:F2", "F2")
    expect(point).toMatchObject({ part: "F2", layer: { key: "node:open:F2", ox: 0.5, oy: 0.2 } })
    const words = onCard(pinAt(10, 10, { w: 100, h: 100 }, { i: 3, b: { x: 0, y: 0, w: 100, h: 20 }, words: "COLD OPEN" }), "s:", "script.ts")
    expect(words.part).toBe("script.ts: COLD OPEN")
    expect(words.layer?.key).toBe("node:s:|text:3")
  })

  it("is drawn on its card only, and a page's pins stay off the canvas", () => {
    expect(pinIsIn("node:open:F2", "open:F2")).toBe(true)
    expect(pinIsIn("node:open:F2", "open:F1")).toBe(false)
    expect(pinIsIn("node:open:F2", undefined)).toBe(false)
    expect(pinIsIn("text:4", undefined)).toBe(true)
    expect(pinIsIn(undefined, undefined)).toBe(true)
    expect(pinIsIn(undefined, "open:F2")).toBe(false)
    // an option named with a colon is its own card
    expect(pinIsIn("node:q:A: B", "q:A")).toBe(false)
    expect(pinIsIn("node:q:A|text:1", "q:A")).toBe(true)
  })
})
