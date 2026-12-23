// raea check TAKE IN-OUT's USE span: each bad edge at the nearest clean place, within reach, a frame clear of a word
// and on the 30 fps grid (snap.ts; 12-08)
import { expect, test } from "bun:test"
import { FRAME, nearest, REACH, snapped } from "../src/snap.ts"
import type { Word } from "../src/media.ts"
import { checked, clipCheck } from "../src/points.ts"
import { settled } from "../../video/src/heard.ts"

const gaps = { in: [[1.0, 1.3], [5.5, 5.7]], out: [[3.8, 4.1], [9.0, 9.0]] }
const onGrid = (x: number) => Math.abs(x / FRAME - Math.round(x / FRAME)) < 0.03

test("a bad start goes to the nearest place a clip may start, a bad end to the nearest it may end, a frame inside", () => {
  const [a, b] = snapped(1.5, 4.5, { start: true, end: true }, gaps, [])!
  expect(a).toBeGreaterThanOrEqual(1.0 + FRAME - 1e-3)
  expect(a).toBeLessThanOrEqual(1.3 - FRAME + 1e-3)
  expect(b).toBeLessThanOrEqual(4.1 - FRAME + 1e-3)
  expect(onGrid(a) && onGrid(b)).toBe(true)
  expect(snapped(1.5, 4.5, { start: true, end: false }, gaps, [])![1]).toBe(4.5)
})

test("a frame rounding of the chosen point stays in its clean range", () => {
  for (const t of [0.5, 1.15, 2.9, 4.6]) {
    const c = nearest(t, gaps.out.concat(gaps.in))!
    const r = [...gaps.out, ...gaps.in].find(([x, y]) => c >= x - 1e-9 && c <= y + 1e-9)!
    for (const f of [Math.floor(c / FRAME) * FRAME, Math.ceil(c / FRAME) * FRAME, c + FRAME / 2, c - FRAME / 2]) {
      if (r[1] - r[0] >= 2 * FRAME) expect(f >= r[0] - 1e-6 && f <= r[1] + 1e-6).toBe(true)
    }
  }
})

test("an edge with no clean place in reach, or a span that would be gone, has no USE span", () => {
  expect(nearest(20, gaps.in)).toBeNull()
  expect(nearest(1.2 + REACH, gaps.in)).not.toBeNull()
  expect(snapped(1.5, 30, { start: false, end: true }, gaps, [])).toBeNull()
  expect(snapped(4.0, 4.2, { start: true, end: true }, { in: [[4.1, 4.1]], out: [[4.2, 4.2]] }, [])).toBeNull()
})

test("a take's clean places are found once and read back while the take and its words are unchanged", async () => {
  const { keptGaps } = await import("../src/snap.ts")
  const { mkdtempSync, writeFileSync, rmSync, utimesSync } = await import("node:fs")
  const os = await import("node:os")
  const path = await import("node:path")
  const d = mkdtempSync(path.join(os.tmpdir(), "kept-gaps-"))
  try {
    const take = path.join(d, "Take.mp4")
    writeFileSync(take, "x")
    writeFileSync(path.join(d, "Take.words.json"), "[]")
    let found = 0
    const find = async () => (found++, gaps)
    expect(await keptGaps(take, find, path.join(d, "kept"))).toEqual(gaps)
    expect(await keptGaps(take, find, path.join(d, "kept"))).toEqual(gaps)
    expect(found).toBe(1)
    // words heard again: found again
    writeFileSync(path.join(d, "Take.words.json"), '[{"text":"hi","start_ms":0,"end_ms":100}]')
    utimesSync(path.join(d, "Take.words.json"), new Date(), new Date(Date.now() + 5000))
    await keptGaps(take, find, path.join(d, "kept"))
    expect(found).toBe(2)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test("a word the transcript runs on over the next ends in the pause before it, and a clip is held to the check's own test", () => {
  // made-up words as a transcriber times them: "lots." is said by 1.90 s, then a pause to 2.10; "Well" starts on the
  // tail of "what?", two voices with no pause
  const take = [["we", 1.0, 1.3], ["paid", 1.3, 1.6], ["lots.", 1.6, 2.4], ["Then", 2.1, 2.4], ["what?", 2.4, 3.2], ["Well", 2.7, 3.1], ["fine.", 3.1, 3.5]].map(([text, start, end]) => ({ text, start, end }) as Word)
  const l = { start: 0, db: Array.from({ length: 500 }, (_, i) => ((i >= 100 && i < 190) || (i >= 210 && i < 350) ? -20 : -60)) }
  // as timed, an out point in the pause after "lots." is inside "lots."
  expect(clipCheck("take.mp4", 0.95, 2.0, take, l).cuts).toEqual({ start: false, end: true })
  const ws = settled(take, () => l)
  expect(ws[2].end).toBe(1.915)
  expect(ws.filter((_, i) => i !== 2)).toEqual(take.filter((_, i) => i !== 2))
  // settled, that clip is clean, and one ending inside "what?" moves to where no word is cut
  const [clean, moved] = checked([{ from: 0.95, to: 2.0 }, { from: 2.05, to: 2.9 }], "take.mp4", ws, l)
  expect([clean, moved[2]]).toEqual([[0.95, 2.0, "clean"], "moved"])
  expect(clipCheck("take.mp4", moved[0], moved[1], ws, l).cuts).toBeNull()
})

test("a replacement cannot pull in the first word of the next sentence or leave a sentence tail", () => {
  const speech = [
    { text: "Ready?", start: .2, end: .9 }, { text: "Will", start: .95, end: 1.15 },
    { text: "you", start: 1.15, end: 1.4 }, { text: "join?", start: 1.4, end: 1.8 },
  ]
  const both = { in: [[1.14, 1.16]], out: [[1.14, 1.16]] }
  expect(snapped(.1, .9, { start: false, end: true }, both, speech)).toBeNull()
  expect(snapped(.1, .9, { start: false, end: true }, { in: [], out: [...both.out, [1.84, 1.86]] }, speech)).toEqual([.1, 1.85])
  expect(snapped(1, 2, { start: true, end: false }, both, speech)).toBeNull()
  expect(snapped(.1, .9, { start: false, end: true }, { in: [], out: [[.91, .93]] }, speech)).toEqual([.1, .92])
})

test("a repair leaves room for the end of the word inside a wide measured pause", () => {
  const span = snapped(.2, 1.1, { start: false, end: true }, { in: [], out: [[1.2, 1.6]] }, [])
  expect(span).toEqual([.2, 1.3])
})

test("a repair keeps the selected words even when a new edge would be between sentences", () => {
  const words = [
    { text: "Almost.", start: .1, end: .45 }, { text: "All", start: .6, end: .76 },
    { text: "done.", start: .8, end: 1.2 }, { text: "Thanks.", start: 1.4, end: 1.95 },
  ]
  const inside = { in: [[.78, .8]], out: [[1.25, 1.29]] }
  expect(snapped(.59, 2.1, { start: true, end: false }, inside, words)).toBeNull()
  expect(snapped(.59, 1.96, { start: false, end: true }, inside, words)).toBeNull()
  const wider = { in: [[.49, .55]], out: [[2, 2.3]] }
  expect(snapped(.59, 1.96, { start: true, end: true }, wider, words)).toEqual([.52, 2.1])
})

test("a closer start that drops the first sentence does not hide a safe earlier start",()=>{
  const speech=[{text:"Yes.",start:1,end:1.14},{text:"Absolutely.",start:1.2,end:1.65}]
  expect(snapped(1.01,2,{start:true,end:false},{in:[[.7,.8],[1.15,1.19]],out:[]},speech)).toEqual([.75,2])
})
