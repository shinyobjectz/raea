import { expect, test } from "vitest"
import type { Item } from "@/model/types"
import { hint, loop, tasks } from "./first-session"

// raea docs/onboarding.feature OB7: the loop's hints in order, each from state, and Getting started ticking itself.

const item = (id: string, o: Partial<Item> = {}) => ({ id, title: "Fernbrook sting", project: "p-1", status: "ready", about: [], when: `2026-11-04T10:0${id.length}:00Z`, notes: [], media: [], ...o }) as unknown as Item
const none = { dismissed: [], opened: false }

test("nothing posted yet, no hint", () => {
  expect(hint([], "p-1", null, none)).toBeNull()
  expect(hint([item("i-1", { status: "planned" })], "p-1", null, none)).toBeNull()
})

test("the hints follow the loop: open it, leave a note, versions stack, then find", () => {
  const first = item("i-1")
  expect(hint([first], "p-1", null, none)).toBe("open")
  expect(hint([first], "p-1", "i-1", { ...none, opened: true })).toBe("note")
  const noted = item("i-1", { notes: [{ id: "n", text: "warmer", author: { kind: "person", name: "me" }, when: "" }] })
  expect(hint([noted], "p-1", "i-1", { ...none, opened: true })).toBe("versions")
  expect(hint([noted, item("i-22", { replaces: "i-1" })], "p-1", null, { ...none, opened: true })).toBe("find")
})

test("a dismissed hint stays dismissed, and other projects' items don't count", () => {
  expect(hint([item("i-1")], "p-1", null, { dismissed: ["open"], opened: false })).toBeNull()
  expect(hint([item("i-1", { project: "p-2" })], "p-1", null, none)).toBeNull()
  expect(loop([item("i-1")], undefined).first).toBeUndefined()
})

test("Getting started ticks itself and is finished when the loop is, optional tasks aside", () => {
  const noted = item("i-1", { notes: [{ id: "n", text: "warmer", author: { kind: "person", name: "me" }, when: "" }] })
  const o = { agent: "kimi", opened: true, posted: false, footage: false }
  expect(tasks([noted], "p-1", o).finished).toBe(false)
  const done = tasks([noted, item("i-22", { replaces: "i-1" })], "p-1", o)
  expect(done.finished).toBe(true)
  expect(done.list.filter((t) => !t.done).map((t) => t.task)).toEqual(["post", "footage"])
})
