import { describe, expect, it as test, vi } from "vitest"
import { notePrompt } from "./notes"

// The turn an outside AI (Claude over ACP) gets for a person's note: the item, where the note points, the words, and
// the raea show that answers it, so version 2 replaces the item it was made from.
describe("notePrompt", () => {
  const item = { id: "i-acp-1", title: "Logo sting", type: "watch" as const }
  test("names the item and the version that answers it", () => {
    const p = notePrompt(item, { text: "Make it warmer and a little slower." })
    expect(p).toContain('A note on "Logo sting" (item i-acp-1):\nMake it warmer and a little slower.')
    expect(p).toContain("raea show FILE --replaces i-acp-1")
  })
  test("names the picture it was written on, once: a comment's beside its id, a note's own under its words", () => {
    const withComment = { ...item, comments: [{ id: "cm-1", text: "Brighter here", pin: { kind: "time" as const, t: 3 } }] } as unknown as Parameters<typeof notePrompt>[0]
    const p = notePrompt(withComment, { text: "Brighter here", comments: ["cm-1"] }, { "cm-1": "the frame there: /s/i-acp-1--cm-1.png" })
    expect(p).toContain("This note is cm-1 (the frame there: /s/i-acp-1--cm-1.png).")
    expect(p.match(/Brighter here/g)).toHaveLength(1)
    const own = notePrompt(item, { id: "n-1", text: "Too dark", pin: { kind: "place", x: 0.5, y: 0.5 } }, { "n-1": "the picture there, with what was drawn on it: /s/i-acp-1--n-1.png" })
    expect(own).toContain("Too dark\nThe picture there, with what was drawn on it: /s/i-acp-1--n-1.png")
  })
  test("says where a pinned note points", () => {
    expect(notePrompt(item, { text: "Brighter here", pin: { kind: "time", t: 3 } })).toMatch(/\(item i-acp-1\) at \S+:\nBrighter here/)
  })
  test("reads a note's marks as words: an arrow a direction, a strike a removal, a box the thing (FP11b)", () => {
    const p = notePrompt(item, {
      text: "Too big, and wrong place",
      pin: {
        kind: "place",
        x: 0.7,
        y: 0.3,
        t: 2,
        marks: [
          { kind: "box", points: [[0.5, 0.6], [0.1, 0.2]], layers: ["logo"] },
          { kind: "arrow", points: [[0.3, 0.4], [0.8, 0.1]], layers: ["logo", "sky"] },
          { kind: "strike", points: [[0.1, 0.9], [0.4, 0.9]] },
          { kind: "pen", points: [[0.2, 0.5], [0.3, 0.55], [0.45, 0.5]], color: "#ffd23f", layers: ["title"] },
        ],
      },
    })
    expect(p).toContain("Too big, and wrong place\nMarked (box, 10%, 20% to 50%, 60%): logo\nArrow: move logo toward 80%, 10%\nStruck through: remove the thing at 10%, 90%\nDrawn over (a line from 20%, 50% to 45%, 50%): title")
    expect(notePrompt(item, { text: "No marks", pin: { kind: "place", x: 0.5, y: 0.5 } })).not.toContain("Marked")
  })
  test("reads a box on the sound as its span and its pitch (FP11c)", () => {
    const p = notePrompt(item, { text: "That hiss", pin: { kind: "time", t: 2, to: 4, marks: [{ kind: "box", on: "sound", points: [[0.2, 0.6], [0.4, 1]] }] } })
    expect(p).toMatch(/That hiss\nMarked on the sound \(box, \S+ to \S+, [\d.]+ kHz to 11 kHz\): the sound there/)
    expect(notePrompt(item, { text: "Here", pin: { kind: "time", t: 2 } })).not.toContain("Marked")
  })
})

// A note on an item nobody's session is behind (it has no inbox, or its poster's session has gone) opens a new chat with
// it: it was marked sent and went nowhere (B337).
describe("routeNote with no session to hear it", () => {
  for (const [who, by] of [["an item with no poster", undefined], ["an item whose poster has gone", { name: "Claude", inbox: "claude-code-1", gone: true }]] as const)
    test(`${who}: a new chat with the note in its box`, async () => {
      const { routeNote } = await import("./notes")
      const item = { id: "i-test-open", title: "Cut one", type: "watch", project: "p-test", connection: "", by, notes: [], comments: [] }
      const note = { id: "n-1", text: "Warmer, please", author: { kind: "person" as const, name: "me" }, when: "" }
      const at = { hash: "" }
      vi.stubGlobal("location", at)
      // the host's classify isn't there in a test: the note must have gone before it is asked
      vi.stubGlobal("fetch", () => Promise.reject(new Error("no host")))
      try {
        await routeNote({ item: () => item as never, updateItem: () => {}, setWorking: () => {}, brief: () => "" } as never, note as never).catch(() => {})
        const words = decodeURIComponent(at.hash.replace("#/chats/new?ask=", ""))
        expect(words).toContain('A note on "Cut one" (item i-test-open)')
        expect(words).toContain("Warmer, please")
      } finally {
        vi.unstubAllGlobals()
      }
    })
})
