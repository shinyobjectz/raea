import { expect, test } from "bun:test"
import { blocksOf, need, reading } from "../src/packs/reading.ts"

type L = [number, number, number, number, string, number]
const line = (y: number, text: string, h = 48): L => [60, y, 420, h, text, 0.95]
const frames = (n: number, at: (t: number) => L[]) => Array.from({ length: n }, (_, i) => ({ h: 960, lines: at(i / 2) }))
const none = () => false

test("time to read: half a second, then 3 words a second", () => {
  expect(need(6)).toBeCloseTo(2.5)
})

test("a wordy card up for a second is an error; held long enough, it passes", () => {
  const card = [line(300, "How does your group do"), line(360, "Secret Santa this year?"), line(420, "Names in a hat or chaos")]
  const quick = blocksOf(frames(10, (t) => (t < 1 ? card : [])), 2, none)
  expect(quick.length).toBe(1)
  expect(quick[0].words).toBe(15)
  expect(reading(quick)[0].level).toBe("error")
  expect(reading(blocksOf(frames(16, (t) => (t < 6 ? card : [])), 2, none))).toEqual([])
})

test("a phone's screen and small print are texture: a warning that asks, never an error", () => {
  const screen = [line(40, "12:59", 18), line(300, "Awesome, your exchange is created! Invite everyone", 18)]
  const f = reading(blocksOf(frames(6, (t) => (t < 0.5 ? screen : [])), 2, none))
  expect(f.length).toBe(1)
  expect(f[0].level).toBe("warn")
  expect(f[0].says).toContain("texture")
})

test("a frame full of lines (a shelf of labels) is left out, and words said as they show are read with the voice", () => {
  const shelf = Array.from({ length: 9 }, (_, i) => line(100 + i * 80, `Body Butter Mango ${i}`))
  expect(blocksOf(frames(4, () => shelf), 2, none)).toEqual([])
  const heard = "so good I want to eat it".split(" ").map((t, i) => ({ text: t, start: 0.2 + i * 0.3, end: 0.45 + i * 0.3 }))
  expect(blocksOf(frames(4, (t) => (t < 0.5 ? [line(300, "SO GOOD I WANT TO EAT IT")] : [])), 2, none, heard)).toEqual([])
})
