import { describe, expect, test } from "vitest"
import { notePrompt } from "@/agent/notes"
import { fromItem, fromItemLine, onSentTo, sentTo } from "./fromItem"

describe("what was sent from an item, as the chat shows it", () => {
  const item = { id: "i-reel-2", title: "Reel: the open", type: "watch" as const, comments: [] }

  test("a note: its words and what it's on, without what the agent is asked to do", () => {
    const f = fromItem(notePrompt(item, { text: "Warmer here\nand slower", pin: { kind: "time", t: 3 } as never, comments: [] }))
    expect(f?.kind).toBe("note")
    expect(f?.on).toMatch(/^Reel: the open at /)
    expect(f?.words).toBe("Warmer here\nand slower")
    expect(fromItemLine(f!)).toMatch(/^Note on Reel: the open at .*: Warmer here …$/)
  })

  test("a note with no pin", () => {
    expect(fromItem(notePrompt(item, { text: "Too long", comments: [] }))).toEqual({ kind: "note", on: "Reel: the open", words: "Too long" })
  })

  test("a sitting's edits: their numbered lines", () => {
    const p = `Edits made by hand on the timeline of "Reel: the open" (item i-reel-2).\n\nThey are decisions.\n1. Cut scene 2\n2. Moved scene 3 to 0:04\n\nWhat is yours to do: post it.`
    expect(fromItem(p)).toEqual({ kind: "edits", on: "Reel: the open", words: "1. Cut scene 2\n2. Moved scene 3 to 0:04" })
  })

  test("anything else is the person's own message", () => {
    expect(fromItem("Make it warmer")).toBeNull()
  })

  test("whoever listens hears where something was sent, until they stop", () => {
    const heard: string[] = []
    const stop = onSentTo((c) => heard.push(c))
    sentTo("c-1")
    stop()
    sentTo("c-2")
    expect(heard).toEqual(["c-1"])
  })
})

test("a prompt sent from an item is known by its start, as a replayed session's first chunk has it", async () => {
  const { startsFromItem } = await import("./fromItem")
  expect(startsFromItem('A note on "Reel" (item i-1):')).toBe(true)
  expect(startsFromItem('Edits made by hand on the timeline of "Reel"')).toBe(true)
  expect(startsFromItem("A note on the reel")).toBe(false)
})
