import { expect, test } from "bun:test"
import { settled } from "../../video/src/heard.ts"
import { takes } from "../../video/src/take.tsx"
import { clipCheck, gapsOf } from "../src/points.ts"

const src = "interview.mov"
const words = [
  { text: "All", start: .2, end: .6 }, { text: "set?", start: .6, end: 1.48 },
  { text: "Already", start: 1.52, end: 1.94 }, { text: "done.", start: 1.94, end: 2.6 },
]
// “set?” ends at 0.96. The first syllable of “Already” precedes its recorded start.
// A short dip between syllables fools a check that reads only the 10 ms at the edit.
const db = Array(320).fill(-57).fill(-17, 20, 96).fill(-21, 128, 140).fill(-15, 154, 260)
const levels = { start: 0, db }

test("the real pause is a safe exit and the quiet inside the next word is not", () => {
  const heard = settled(words, () => levels)
  expect(clipCheck(src, .1, 1.08, heard, levels).cuts).toBeNull()
  expect(clipCheck(src, .1, 1.5, heard, levels).cuts?.end).toBe(true)
  expect(heard[2].start).toBeLessThanOrEqual(1.28)
  expect(words[2].start).toBe(1.52)
  expect(settled(heard, () => levels)).toEqual(heard)
})

test("raw words and prepared points agree on complete words for seconds and phrases", () => {
  const points = JSON.parse(JSON.stringify(gapsOf(src, words, levels)))
  const take = takes({ mic: { src, words } }, { mic: points })
  for (const fps of [24, 25, 30, 60]) {
    for (const end of [1.08, "All set"]) {
      const clip = take("mic", .1, end, { fps })
      expect(clip.seconds[1]).toBeGreaterThanOrEqual(.96)
      expect(clip.seconds[1]).toBeLessThan(1.28)
      expect(clip.words.map(w => w.text)).toEqual(["All", "set?"])
    }
    const next = take("mic", "Already", 2.75, { fps })
    expect(next.seconds[0]).toBeLessThanOrEqual(1.28)
    expect(next.words[0].text).toBe("Already")
  }
})

test("do not change adjacent words for unbroken speech, a transient, room tone or absent levels", () => {
  for (const samples of [[], db.map(() => -50), db.slice().fill(-19, 96, 154), db.slice().fill(-57, 130, 154)]) {
    expect(settled(words, () => ({ start: 0, db: samples }))).toEqual(words)
  }
})

test("a quieter consonant above room tone is not a pause", () => {
  const hiss = db.slice().fill(-47, 105, 120)
  expect(settled(words, () => ({ start: 0, db: hiss }))).toEqual(words)
})
