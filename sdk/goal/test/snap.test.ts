// raea check TAKE IN-OUT's USE span: each bad edge at the nearest clean place, within reach, a frame clear of a word
// and on the 30 fps grid (snap.ts; 12-08)
import { expect, test } from "bun:test"
import { FRAME, nearest, REACH, snapped } from "../src/snap.ts"

const gaps = { in: [[1.0, 1.3], [5.5, 5.7]], out: [[3.8, 4.1], [9.0, 9.0]] }
const onGrid = (x: number) => Math.abs(x / FRAME - Math.round(x / FRAME)) < 0.03

test("a bad start goes to the nearest place a clip may start, a bad end to the nearest it may end, a frame inside", () => {
  const [a, b] = snapped(1.5, 4.5, { start: true, end: true }, gaps)!
  expect(a).toBeGreaterThanOrEqual(1.0 + FRAME - 1e-3)
  expect(a).toBeLessThanOrEqual(1.3 - FRAME + 1e-3)
  expect(b).toBeLessThanOrEqual(4.1 - FRAME + 1e-3)
  expect(onGrid(a) && onGrid(b)).toBe(true)
  expect(snapped(1.5, 4.5, { start: true, end: false }, gaps)![1]).toBe(4.5)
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
  expect(snapped(1.5, 30, { start: false, end: true }, gaps)).toBeNull()
  expect(snapped(4.0, 4.2, { start: true, end: true }, { in: [[4.1, 4.1]], out: [[4.2, 4.2]] })).toBeNull()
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
