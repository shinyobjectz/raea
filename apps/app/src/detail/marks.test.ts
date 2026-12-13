import { describe, expect, it } from "vitest"
import { anchorOf, bandLabel, hzAt, hzLabel, layersUnder, markOf, pathOf, samples, SOUND_TOP, soundBoxIn, soundBoxOf, soundMark, thin } from "./marks"

describe("note marks (FP11a)", () => {
  it("makes a mark from one stroke, and nothing from a stroke too small to mean a thing", () => {
    expect(markOf("mark", [[0.2, 0.3]], 4.2)).toEqual({ kind: "mark", points: [[0.2, 0.3]], t: 4.2 })
    expect(markOf("box", [[0.2, 0.3], [0.2005, 0.3]])).toBeNull()
    expect(markOf("box", [[0.1, 0.1], [0.3, 0.2], [0.5, 0.6]])?.points).toEqual([[0.1, 0.1], [0.5, 0.6]])
    expect(markOf("arrow", [[0.1, 0.1], [0.6, 0.4]])?.points).toEqual([[0.1, 0.1], [0.6, 0.4]])
    expect(markOf("lasso", [[0.1, 0.1], [0.5, 0.1]])).toBeNull()
    expect(markOf("box", [[-0.2, 0.1], [1.4, 0.5]])?.points).toEqual([[0, 0.1], [1, 0.5]])
  })

  it("keeps a long outline small, ending where it ended", () => {
    const pts = Array.from({ length: 500 }, (_, i): [number, number] => [i / 500, 0.5])
    const t = thin(pts)
    expect(t.length).toBeLessThanOrEqual(65)
    expect(t[t.length - 1]).toEqual(pts[499])
  })

  it("reads the layers under a lasso from its inside only, and an arrow's thing first", () => {
    const left = (x: number) => (x < 0.5 ? "a" : "b")
    const lasso = markOf("lasso", [[0.05, 0.05], [0.4, 0.05], [0.4, 0.9], [0.05, 0.9]])!
    expect(samples(lasso).every(([x]) => x <= 0.4)).toBe(true)
    expect(layersUnder(lasso, left)).toEqual(["a"])
    const arrow = markOf("arrow", [[0.8, 0.5], [0.1, 0.5]])!
    expect(layersUnder(arrow, left)).toEqual(["b", "a"])
    expect(layersUnder(arrow, () => undefined)).toEqual([])
  })

  it("draws a box and a lasso closed, a strike open", () => {
    expect(pathOf({ kind: "box", points: [[0.5, 0.5], [0.1, 0.2]] })).toBe("M0.1 0.2H0.5V0.5H0.1Z")
    expect(pathOf({ kind: "strike", points: [[0, 0], [1, 1]] })).toBe("M0 0L1 1")
    expect(pathOf({ kind: "lasso", points: [[0, 0], [1, 0], [1, 1]] }).endsWith("Z")).toBe(true)
  })
})

describe("marks drawn before the pin (the picture's toolbar: Pen, Arrow, Box)", () => {
  it("a pen's line is kept open and thinned; a tap is no line", () => {
    const long = Array.from({ length: 200 }, (_, i): [number, number] => [i / 200, 0.5])
    const m = markOf("pen", long)!
    expect(m.kind).toBe("pen")
    expect(m.points.length).toBeLessThanOrEqual(65)
    expect(m.points.at(-1)).toEqual(long.at(-1)!.map((v) => Math.round(v * 1000) / 1000))
    expect(pathOf(m).endsWith("Z")).toBe(false)
    expect(markOf("pen", [[0.5, 0.5], [0.502, 0.5]])).toBeNull()
  })
  it("the pin goes at an arrow's point, a box's top right corner, a line's end", () => {
    expect(anchorOf({ kind: "arrow", points: [[0.1, 0.1], [0.6, 0.7]] })).toEqual([0.6, 0.7])
    expect(anchorOf({ kind: "box", points: [[0.6, 0.8], [0.2, 0.3]] })).toEqual([0.6, 0.3])
    expect(anchorOf({ kind: "pen", points: [[0.1, 0.1], [0.2, 0.4], [0.3, 0.2]] })).toEqual([0.3, 0.2])
  })
  it("the layers under a pen's line are those it crosses", () => {
    const m = { kind: "pen" as const, points: [[0.1, 0.5], [0.9, 0.5]] as [number, number][] }
    expect(layersUnder(m, (x) => (x < 0.5 ? "a" : "b"))).toEqual(expect.arrayContaining(["a", "b"]))
  })
})

describe("a box on the sound (FP11c)", () => {
  it("keeps a drag on the spectrogram as its span and pitch band, and a click as no box", () => {
    expect(soundBoxOf(4, 0.8, 2, 0.2, 10)).toEqual({ from: 2, to: 4, band: [0.2, 0.8] })
    expect(soundBoxOf(2, 0.2, 2.01, 0.8, 10), "no length").toBeNull()
    expect(soundBoxOf(2, 0.5, 4, 0.505, 10), "no height").toBeNull()
    expect(soundBoxOf(-1, -0.5, 12, 1.5, 10)).toEqual({ from: 0, to: 10, band: [0, 1] })
  })

  it("stores it in 0-1 of the piece and of the mel scale, and reads it back", () => {
    const m = soundMark({ from: 2, to: 4, band: [0.2, 0.8] }, 10)
    expect(m).toEqual({ kind: "box", on: "sound", points: [[0.2, 0.2], [0.4, 0.8]] })
    expect(soundBoxIn([{ kind: "box", points: [[0.1, 0.1], [0.2, 0.2]] }, m], 10)).toEqual({ from: 2, to: 4, band: [0.2, 0.8] })
    expect(soundBoxIn([{ kind: "box", points: [[0.1, 0.1], [0.2, 0.2]] }], 10), "a box on the picture isn't one").toBeUndefined()
  })

  it("names a band in Hz", () => {
    expect(hzAt(0)).toBe(0)
    expect(Math.round(hzAt(1))).toBe(SOUND_TOP)
    expect(hzLabel(hzAt(0.5))).toMatch(/^\d+(\.\d)? kHz$/)
    expect(bandLabel([0, 1])).toBe("0 Hz to 11 kHz")
  })
})
