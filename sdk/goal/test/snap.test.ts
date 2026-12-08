// raea check TAKE IN-OUT's USE span: each bad edge at the nearest clean place, within reach (snap.ts; 12-08)
import { expect, test } from "bun:test"
import { nearest, REACH, snapped } from "../src/snap.ts"

const gaps = { in: [[1.0, 1.2], [5.5, 5.6]], out: [[3.9, 4.1], [9.0, 9.0]] }

test("a bad start goes to the nearest place a clip may start, a bad end to the nearest it may end", () => {
  expect(snapped(1.5, 4.5, { start: true, end: true }, gaps)).toEqual([1.2, 4.1])
  expect(snapped(1.5, 4.5, { start: true, end: false }, gaps)).toEqual([1.2, 4.5])
  expect(snapped(5.3, 8.4, { start: true, end: true }, gaps)).toEqual([5.5, 9.0])
})

test("an edge with no clean place in reach, or a span that would be gone, has no USE span", () => {
  expect(nearest(20, gaps.in)).toBeNull()
  expect(nearest(1.1 + REACH, gaps.in)).toBe(1.2)
  expect(snapped(1.5, 30, { start: false, end: true }, gaps)).toBeNull()
  expect(snapped(4.0, 4.2, { start: true, end: true }, { in: [[4.1, 4.1]], out: [[4.2, 4.2]] })).toBeNull()
})
