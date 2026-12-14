// A method's editor (methodedit.js) shows every part of raea's method at a level (a workspace, a workflow) as it's
// worked by there, marked raea's, the workspace's or changed here, and saves or resets one part at a time
// (methodparts.js). The default here is a made-up few parts in raea's shape (GET /v1/settings/method's `default`).
import { expect, test } from "bun:test"
import { changedHere, keysOf, nameOf, parsed, patchOf, resetOf, rowsOf, valueIn, versionChanges } from "../methodparts.js"

const def = {
  text: "How you work: one loop.",
  minutes: { run: 20, due: 18, calm: 15 },
  steps: { render: 8, other: 3 },
  strategy: { work: "Work like a careful colleague.", hand_over: "Hand over with the link first.", checkpoint: "Stop for sign-off." },
}

test("every part of the default, in its order, each with its name", () => {
  expect(keysOf(def)).toEqual(["text", "minutes.run", "minutes.due", "minutes.calm", "steps.render", "steps.other", "strategy.work", "strategy.hand_over", "strategy.checkpoint"])
  expect(keysOf(def).map(nameOf)).toEqual(["The loop", "Run", "Due", "Calm", "Render", "Other", "Work", "Hand over", "Checkpoint"])
})

test("a workspace's parts: raea's unless it changed them, and those marked changed here", () => {
  const rows = rowsOf(def, null, { strategy: { work: "Check twice." }, minutes: { run: 30 } })
  const at = (k: string) => rows.find((r) => r.key === k)!
  expect(at("strategy.work")).toMatchObject({ value: "Check twice.", inherited: def.strategy.work, from: "here", kind: "words", group: "strategy" })
  expect(at("minutes.run")).toMatchObject({ value: 30, inherited: 20, from: "here", kind: "minutes" })
  expect(at("strategy.hand_over")).toMatchObject({ value: def.strategy.hand_over, from: "raea" })
  expect(at("text")).toMatchObject({ value: def.text, from: "raea", group: "text" })
  expect(changedHere(rows)).toBe(2)
  // nothing changed is raea's whole
  expect(rowsOf(def, null, null).every((r) => r.from === "raea" && r.value === r.inherited)).toBe(true)
})

test("a workflow's parts sit over its workspace's: its own win, the workspace's show as the workspace's", () => {
  const ws = { strategy: { work: "Check twice.", hand_over: "Link first, then the notes." } }
  const rows = rowsOf(def, ws, { strategy: { work: "Check three times." } })
  const at = (k: string) => rows.find((r) => r.key === k)!
  expect(at("strategy.work")).toMatchObject({ value: "Check three times.", inherited: "Check twice.", from: "here" })
  expect(at("strategy.hand_over")).toMatchObject({ value: "Link first, then the notes.", inherited: "Link first, then the notes.", from: "workspace" })
  expect(at("strategy.checkpoint")).toMatchObject({ value: "Stop for sign-off.", from: "raea" })
})

test("a save sends only its part; a reset sends null for it, which the API reads as inherited", () => {
  expect(patchOf("strategy.work", "Check twice.")).toEqual({ strategy: { work: "Check twice." } })
  expect(patchOf("minutes.run", 30)).toEqual({ minutes: { run: 30 } })
  expect(patchOf("text", "One loop.")).toEqual({ text: "One loop." })
  expect(resetOf("steps.render")).toEqual({ steps: { render: null } })
  expect(resetOf("text")).toEqual({ text: null })
  expect(valueIn(patchOf("strategy.hand_over", "x"), "strategy.hand_over")).toBe("x")
})

test("what's typed into a part is the API's: minutes a number above 0, words not empty", () => {
  const min = { kind: "minutes" } as never, words = { kind: "words" } as never
  expect(parsed(min, " 25 ")).toBe(25)
  expect(parsed(min, "0")).toBeNull()
  expect(parsed(min, "soon")).toBeNull()
  expect(parsed(words, "  ")).toBeNull()
  expect(parsed(words, "Keep  two spaces.\n")).toBe("Keep  two spaces.\n")
})

test("each version says which parts it changed from the one before", () => {
  const vs = versionChanges(
    [
      { n: 3, at: 3, by: "ana@quorvelle.test", method: null },
      { n: 2, at: 2, by: "ana@quorvelle.test", method: { strategy: { work: "Check twice." }, minutes: { run: 30 } } },
      { n: 1, at: 1, by: "ana@quorvelle.test", method: { strategy: { work: "Check twice." } } },
    ],
    def,
  )
  expect(vs.map((v) => v.changed)).toEqual([["minutes.run", "strategy.work"], ["minutes.run"], ["strategy.work"]])
})
