import { describe, expect, it } from "vitest"
import { simplify, type Stroke, strokesOf, strokesSaid } from "./strokes"

describe("a brushed cutout's strokes (TL7m)", () => {
  it("keep only the points a stroke needs, within the tolerance, and fit what the host takes", () => {
    // a straight drag of 50 points is its two ends; a corner keeps its corner
    const line = Array.from({ length: 50 }, (_, i) => [0.1 + i * 0.01, 0.5] as [number, number])
    expect(simplify(line)).toEqual([[0.1, 0.5], [0.59, 0.5]])
    const corner: [number, number][] = [...Array.from({ length: 20 }, (_, i) => [0.1 + i * 0.01, 0.2] as [number, number]), ...Array.from({ length: 20 }, (_, i) => [0.29, 0.21 + i * 0.01] as [number, number])]
    expect(simplify(corner)).toEqual([[0.1, 0.2], [0.29, 0.2], [0.29, 0.4]])
    // a dot, and a scribble of 2000 points cut to at most 400
    expect(simplify([[0.123456, 0.5]])).toEqual([[0.1235, 0.5]])
    const scribble = Array.from({ length: 2000 }, (_, i) => [0.5 + 0.3 * Math.sin(i * 0.37), 0.5 + 0.3 * Math.cos(i * 0.53)] as [number, number])
    const cut = simplify(scribble)
    expect(cut.length).toBeLessThanOrEqual(400)
    expect(cut[0]).toEqual([0.5, 0.8])
  })

  it("are read back from the clip's props, and said as how many keep and how many take out", () => {
    const strokes: Stroke[] = [{ size: 0.03, points: [[0.4, 0.5]] }, { erase: true, size: 0.05, points: [[0.2, 0.2], [0.3, 0.3]] }]
    expect(strokesOf({ brushStrokes: JSON.stringify(strokes) })).toEqual(strokes)
    expect(strokesOf({ brushStrokes: "not json" })).toEqual([])
    expect(strokesOf(undefined)).toEqual([])
    expect(strokesSaid(strokesOf({ brushStrokes: JSON.stringify(strokes) }))).toBe("1 stroke over what to keep, 1 stroke over what to take out")
    expect(strokesSaid([strokes[0], strokes[0]])).toBe("2 strokes over what to keep")
  })
})
