import { describe, expect, test } from "vitest"
import { byHandLines, pinLabel, spaceLines } from "./pin"

describe("a pin in a scene's space (docs/scene-feed.feature SF3)", () => {
  const pin = { kind: "place" as const, x: 0.4, y: 0.4, t: 1.5, part: "table", space: { point: [-1.9, 0.8, -0.5] as [number, number, number], key: "room.tsx:40:7", radius: 0.3, issue: "shader" as const } }
  test("reads as what it marks, on what, and when", () => {
    expect(pinLabel(pin, { type: "scene" })).toBe("0:01.5 · Shader · table · 30 cm around")
  })
  test("tells its agent the point, the part's code and the kind of problem", () => {
    const lines = spaceLines(pin)
    expect(lines[0]).toContain("[-1.9, 0.8, -0.5]")
    expect(lines[0]).toContain("room.tsx:40:7")
    expect(lines[1]).toContain("how it is shaded")
    expect(spaceLines({ kind: "place", x: 0, y: 0 })).toEqual([])
  })
  test("what was changed by hand goes with the round as lines, never as edits", () => {
    expect(byHandLines({ type: "scene", byHand: [{ line: "crate (room.tsx): position set to [2.4, 0.35, -1.2]" }] })).toContain("- crate (room.tsx): position set to [2.4, 0.35, -1.2]")
    expect(byHandLines({ type: "scene", byHand: [] })).toBe("")
    expect(byHandLines({ type: "watch" })).toBe("")
  })
})
