import { describe, expect, it } from "vitest"
import type { Comment, Question } from "@/model/types"
import { askLayout, pinnedWords, writesOwn } from "./Ask"

const q = (more: Partial<Question> = {}): Question => ({ key: "k", ask: "?", options: ["a", "b"], guess: "a", ...more })

describe("an ask laid out by what it asks", () => {
  it("is a document with a composer when it asks about one script or document", () => {
    expect(askLayout([q({ preview: { kind: "read", name: "spot.script.ts", script: { title: "t", scenes: [] } } })])).toBe("doc")
  })
  it("is content beside a form when its questions show something, a script among others included", () => {
    expect(askLayout([q({ preview: { kind: "video", name: "cut.mp4", media: "m" } }), q({ key: "b" })])).toBe("split")
    expect(askLayout([q({ preview: { kind: "read", name: "s.script.ts" } }), q({ key: "b", preview: { kind: "still", name: "x.png" } })])).toBe("split")
  })
  it("is one page when all it shows is its options' own examples: each sits in its option's card", () => {
    expect(askLayout([q({ previews: { a: { kind: "still", name: "a.png", media: "a" } } })])).toBe("one")
    expect(askLayout([q({ images: { a: "a.png" } })])).toBe("one")
    expect(askLayout([q({ previews: { a: { kind: "sound", name: "a.m4a", media: "a" } } }), q({ key: "b" })])).toBe("one")
    // a question's own content to read or watch keeps the two columns, whatever its options carry
    expect(askLayout([q({ preview: { kind: "video", name: "cut.mp4", media: "m" }, images: { a: "a.png" } })])).toBe("split")
  })
  it("is a plain form when nothing is shown", () => {
    expect(askLayout([q(), q({ key: "b" })])).toBe("form")
  })
})

describe("the answer to a document", () => {
  it("knows an option that means writing notes", () => {
    expect(writesOwn("Notes first (I'll type them)")).toBe(true)
    expect(writesOwn("I'll send changes")).toBe(true)
    expect(writesOwn("Yes, graybox it")).toBe(false)
  })
  it("sends the person's open comments pinned in it, each with the words it's on", () => {
    const c = (text: string, more: Partial<Comment> = {}) => ({ id: text, text, author: { kind: "person", name: "Shane" }, when: "", ...more }) as Comment
    expect(
      pinnedWords([
        c("too long", { pin: { kind: "place", x: 0, y: 0, part: "Scene 2: THE OFFICE" } }),
        c("done already", { resolved: true }),
        c("general"),
        { ...c("agent's"), author: { kind: "agent", agent: "a" } } as Comment,
      ]),
    ).toBe("On “Scene 2: THE OFFICE”: too long\ngeneral")
  })
})
