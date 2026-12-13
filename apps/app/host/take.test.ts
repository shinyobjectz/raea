import { describe, expect, it } from "vitest"
import { beatCut, cut, joinScreens, openOf, toneOf, wanted, wordsOf, type Sentence } from "./take"

const w = (text: string, start: number, end: number) => ({ text, start, end })

describe("a talking take", () => {
  it("joins Parakeet's tokens into words, splitting a number from the word before it", () => {
    const words = wordsOf([w(" just", 1, 1.2), w("2", 1.3, 1.4), w("%", 1.4, 1.5), w(" of", 1.6, 1.7), w(" cre", 1.8, 1.9), w("ative", 1.9, 2.1)])
    expect(words.map((x) => x.text)).toEqual(["just", "2%", "of", "creative"])
  })

  it("cuts the picked sentences tight, clear of the words around them, with the words in the cut's frames", () => {
    const s: Sentence[] = [
      { i: 0, start: 0, end: 1, text: "one two.", words: [w("one", 0.1, 0.4), w("two.", 0.5, 1.0)] },
      { i: 1, start: 1, end: 2, text: "skip.", words: [w("skip.", 1.0, 1.8)] },
      { i: 2, start: 2, end: 4, text: "three four.", words: [w("three", 2.2, 2.5), w("four.", 3.5, 3.9)] },
    ]
    const c = cut(s, [0, 2])
    // "two." ends where "skip." starts, so its stretch ends with it; the pause inside sentence 2 is cut out
    expect(c.segments).toEqual([[0.04, 1], [2.14, 2.56], [3.44, 3.96]])
    expect(c.words.map((x) => x.text)).toEqual(["one", "two.", "three", "four."])
    expect(c.words[2].from).toBe(Math.round(0.95 * 30) + 2)
    expect(c.frames).toBe(29 + 13 + 16)
    expect(c.starts).toEqual([{ i: 0, from: 2 }, { i: 2, from: 31 }])
  })

  it("names a sentence that isn't there", () => {
    expect(() => cut([], [3])).toThrow(/no sentence 3/)
  })
})

describe("a take with no voice", () => {
  const read = (head: string, small: string) => ({ lines: ["app", head, small], rows: [[0.02, 0.02], [0.1, 0.06], [0.2, 0.02]] as [number, number][] })

  it("joins seconds into screens by their headline, the top bar left out, whatever the small lines read", () => {
    const ss = joinScreens([read("Name it", "Pebbles"), read("Name it", "Rocky"), read("Shape it", "Gem")])
    expect(ss.map((s) => [s.from, s.to, s.lines[0]])).toEqual([[0, 2, "Name it"], [2, 3, "Shape it"]])
    expect(ss[0].lines).toEqual(["Name it", "Pebbles", "Rocky"])
  })

  it("reads a headline set on two lines as one", () => {
    const ss = joinScreens([{ lines: ["app", "Which days", "suit you?", "Mon"], rows: [[0.02, 0.02], [0.1, 0.05], [0.16, 0.05], [0.3, 0.02]] }])
    expect(ss[0].headline).toBe("Which days suit you?")
  })

  it("finds the tallest stretch with no text", () => {
    expect(openOf([[0.1, 0.1], [0.5, 0.05]])).toEqual([0.55, 1])
    expect(openOf([[0.6, 0.1]])).toEqual([0, 0.6])
  })

  it("calls the footage light when most of the picked shots are bright screens", () => {
    const ss = [{ i: 0, from: 0, to: 1, lines: [], luma: 220 }, { i: 1, from: 1, to: 2, lines: [], luma: 40 }]
    expect(toneOf(ss, [{ screen: 0 }, { screen: 0 }, { screen: 1 }])).toBe("light")
    expect(toneOf(ss, [{ screen: 1 }, { screen: 1 }, { screen: 0 }])).toBe("dark")
  })

  it("cuts the shots on the bed's beats, each starting inside its screen", () => {
    const ss = [{ i: 0, from: 0, to: 5, lines: ["a"] }, { i: 1, from: 5, to: 20, lines: ["b"] }]
    const beats = { tempo: 120, perBar: 4, beats: Array.from({ length: 20 }, (_, k) => 0.1 + 0.5 * k) }
    const c = beatCut(ss, beats, [{ screen: 0, at: 4.5, beats: 2 }, { screen: 1, at: 2, beats: 4, y: 0.8, zoom: 1.5 }])
    // shot 1 is frame 0 to beat 2 (frame 33); it can't start past 5 - 1.1 s, so it starts at 3.9
    expect(c.segments).toEqual([[3.9, 5], [5, 7]])
    expect(c.beats.slice(0, 3)).toEqual([0, 18, 33])
    expect(c.frames).toBe(Math.round(3.1 * 30))
    expect(c.shots[1]).toEqual({ x: 0.5, y: 0.8, zoom: 1.5 })
    expect(c.starts.map((s) => s.beat)).toEqual([0, 2])
    expect(() => beatCut(ss, beats, [{ screen: 3, at: 0, beats: 1 }])).toThrow(/no screen 3/)
  })
})

describe("a deliverable's length", () => {
  it("reads a range, one length, or none", () => {
    expect(wanted("Reel · 9:16 · 20-25 s")).toEqual([20, 25])
    expect(wanted("Promo · 9:16 · 16–20 s")).toEqual([16, 20])
    expect(wanted("Spot · 16:9 · 30 s")).toEqual([27, 33])
    expect(wanted("Poster · 4:5")).toBeUndefined()
  })
})
