import { expect, test } from "bun:test"
import { captionsOf, compare, fit, letters } from "../src/packs/captions.ts"
import { voice } from "../src/packs/voice.ts"

// what the reader saw, two frames a second: phrase captions in one row (y 120 of 960), as Elfster's cut 1 had them
const w = (text: string, start: number, end: number) => ({ text, start, end })
const said = "Everyone has a fake I love it face when they get a bad gift. How bad is yours? Thanks. Oh my, like how did you know? Now I know for sure, okay, this is what they wanted, and everyone's happy."
  .split(" ").map((t, i) => w(t, 0.2 + i * 0.3, 0.45 + i * 0.3))
const at = (t: number) => said.find((x) => x.start <= t && x.end >= t)
const shownLines: [number, number, string][] = [
  [0.1, 1.4, "Everyone has a fake"], [1.4, 2.6, "'I love it' face"], [2.6, 3.8, "for a bad gift."], [3.8, 5.0, "How bad is yours?"],
  [5.0, 5.9, "Oh, thanks!"], [5.9, 7.1, "Oh my god,"], [7.1, 8.6, "like, how did you know?"], [8.6, 9.6, "Now I know for sure"],
  [9.6, 11.4, "what they wanted,"], [11.4, 12.6, "and everyone's happy."],
]
const frames = Array.from({ length: 27 }, (_, i) => {
  const t = i / 2
  const l = shownLines.find(([a, b]) => t >= a && t < b)
  return { h: 960, lines: l ? [[60, 110, 420, 26, l[2], 0.95] as [number, number, number, number, string, number]] : [] }
})

test("a caption is fitted to the stretch of speech it says", () => {
  expect(fit("forabadgift", letters("when they get a bad gift")).dist).toBe(3)
  // a badge in capitals that echoes the line ("BODY BUTTER · UP TO 96") is held to the stricter fit (0.3), and misses it
  expect(fit("bodybutterupto96", letters("body butter delivers up to 96 hours")).dist / 16).toBeGreaterThan(0.3)
})

test("captions that change or drop words are found; the same words pass", () => {
  void at
  const shown = captionsOf(frames, 2, said)
  expect(shown.length).toBeGreaterThanOrEqual(8)
  const f = compare(shown, said)
  // "for" stands in for "get", "god" was never said
  expect(f.some((x) => x.kind === "shown" && x.says.includes("god"))).toBe(true)
  // "when they" (before "get"), and "okay, this is" between captioned words, are dropped
  expect(f.some((x) => x.kind === "dropped" && x.level === "error" && x.says.includes("okay, this is"))).toBe(true)
  // captions that say exactly what's said find nothing
  const exact = said.reduce<[number, number, string][]>((a, x, i) => (i % 4 === 0 ? [...a, [x.start, said[Math.min(i + 3, said.length - 1)].end, said.slice(i, i + 4).map((y) => y.text).join(" ")]] : a), [])
  const fr2 = Array.from({ length: 27 }, (_, i) => {
    const t = i / 2
    const l = exact.find(([a, b]) => t >= a && t < b)
    return { h: 960, lines: l ? [[60, 110, 420, 26, l[2], 0.95] as [number, number, number, number, string, number]] : [] }
  })
  expect(compare(captionsOf(fr2, 2, said), said).filter((x) => x.level === "error")).toEqual([])
})

test("hook text alone isn't a caption track", () => {
  const hook = Array.from({ length: 27 }, (_, i) => ({ h: 960, lines: i < 6 ? [[60, 110, 420, 26, "Everyone has a fake 'I love it' face", 0.95] as [number, number, number, number, string, number]] : [] }))
  expect(captionsOf(hook, 2, said)).toEqual([])
})

test("the voice pack: dialogue on top of the mix, every line even", () => {
  const words = Array.from({ length: 25 }, (_, i) => w("word", 0.2 + i * 0.8, 0.5 + i * 0.8))
  // speech at -20 dB, the bed between words at -40: 20 dB on top, nothing found
  const level = (bed: number, quietFrom = 99) => Array.from({ length: 2100 }, (_, f) => {
    const t = f / 100
    const inWord = words.some((x) => t >= x.start && t < x.end)
    return inWord ? (t >= quietFrom ? -29 : -20) : bed
  })
  expect(voice(level(-40), words)).toEqual([])
  // the bed at -24 between words: 4 dB on top, buried
  expect(voice(level(-24), words).some((x) => x.kind === "buried" && x.level === "error")).toBe(true)
  // a line 9 dB quieter than the rest (words 15 on are one line with no gap > 0.7 s: all of them here, so split a line)
  const two = [...words.slice(0, 20), ...words.slice(20).map((x) => ({ ...x, start: x.start + 1, end: x.end + 1 }))]
  const lv = Array.from({ length: 2300 }, (_, f) => {
    const t = f / 100
    const x = two.find((y) => t >= y.start && t < y.end)
    return x ? (two.indexOf(x) >= 20 ? -29 : -20) : -45
  })
  const third = [...two, ...words.slice(0, 10).map((x) => ({ ...x, start: x.start + 23, end: x.end + 23 }))]
  const lv3 = [...lv, ...Array.from({ length: 600 }, (_, f) => (third.slice(40).some((y) => (2300 + f) / 100 >= y.start && (2300 + f) / 100 < y.end) ? -20 : -45))]
  expect(voice(lv3, third).some((x) => x.kind === "quiet" && x.level === "error")).toBe(true)
})
