import { expect, test } from "vitest"
import { plan, RECENT, type Candidate } from "./policy"

const GB = 1024 ** 3
const NOW = 100 * RECENT
const file = (name: string, gb: number, o: Partial<Candidate> = {}): Candidate => ({ project: "p", top: "/r", name, oid: name, size: gb * GB, used: 0, inUse: false, safe: true, ...o })

test("under the slider, nothing leaves", () => {
  expect(plan([file("a", 1), file("b", 1)], {}, { home: false, bytes: 4 * GB }, NOW).go).toEqual([])
})

test("over the slider, the oldest-used go first until it's under", () => {
  const files = [file("new", 2, { used: 50 * RECENT }), file("old", 2, { used: 10 * RECENT }), file("older", 2, { used: 5 * RECENT })]
  const p = plan(files, {}, { home: false, bytes: 3 * GB }, NOW)
  expect(p.go.map((c) => c.name)).toEqual(["older", "old"])
  expect(p.over).toBe(0)
})

test("a file that isn't safe, is in use, or was opened lately stays, and what's left over is said", () => {
  const files = [file("unsafe", 2, { safe: false }), file("used", 2, { inUse: true }), file("lately", 2, { used: NOW - 1000 })]
  const p = plan(files, {}, { home: false, bytes: 1 * GB }, NOW)
  expect(p.go).toEqual([])
  expect(p.over).toBe(5 * GB)
})

test("cloud only lets every safe file go whatever the slider; this Mac keeps all; home keeps everything", () => {
  const files = [file("a", 1, { project: "c" }), file("b", 1, { project: "h" }), file("c", 1, { project: "c", inUse: true })]
  const modes = { c: "cloud", h: "here" } as const
  expect(plan(files, modes, { home: false, bytes: 100 * GB }, NOW).go.map((c) => c.name)).toEqual(["a"])
  expect(plan(files, { h: "here" }, { home: false, bytes: 0 }, NOW).go.map((c) => c.name)).toEqual(["a"])
  expect(plan(files, modes, { home: true, bytes: 0 }, NOW).go).toEqual([])
})
