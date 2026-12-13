import { describe, expect, it } from "vitest"
import { empty, find, parse, pieces, within } from "./find"

describe("the sidebar's search", () => {
  it("reads words and plain filters", () => {
    expect(parse("  Launch film in:raea @kimi today ")).toEqual({ words: ["launch", "film"], in: "raea", agent: "kimi", days: 0 })
    expect(parse("is:archived agent:claude week")).toEqual({ words: [], agent: "claude", archived: true, days: 7 })
    // a filter half typed narrows nothing and isn't looked for
    expect(parse("in: is:w @")).toEqual({ words: [] })
    expect(empty(parse("  "))).toBe(true)
    expect(empty(parse("is:working"))).toBe(false)
  })
  it("needs every word, and ranks a name's whole word over a start, a middle and letters in order", () => {
    const name = (text: string) => [{ text, weight: 3 }]
    expect(find(["film"], name("Launch film"))!.score).toBeGreaterThan(find(["fil"], name("Launch film"))!.score)
    expect(find(["fil"], name("Launch film"))!.score).toBeGreaterThan(find(["aun"], name("Launch film"))!.score)
    expect(find(["aun"], name("Launch film"))!.score).toBeGreaterThan(find(["lnch"], name("Launch film"))!.score)
    expect(find(["lnch"], name("Launch film"))!.marks).toEqual([[0, 1], [3, 6]])
    expect(find(["launch", "ugc"], name("Launch film"))).toBeNull()
    expect(find(["xq"], name("Launch film"))).toBeNull()
    expect(find(["cafe"], name("Café ad"))!.marks).toEqual([[0, 4]])
  })
  it("finds a word outside the name and says where", () => {
    const f = find(["hero", "forearms"], [{ text: "Hero", weight: 3 }, { as: "card", text: "Body: thicker forearms", weight: 1 }])!
    expect(f.marks).toEqual([[0, 4]])
    expect(f.also).toEqual({ as: "card", text: "Body: thicker forearms", marks: [[14, 22]] })
  })
  it("cuts a name at what was found", () => {
    expect(pieces("Launch film", [[7, 11]])).toEqual([["Launch ", false], ["film", true]])
    expect(pieces("Launch", [])).toEqual([["Launch", false]])
  })
  it("knows today, yesterday and this week", () => {
    const now = new Date(2026, 10, 10, 15)
    expect(within(new Date(2026, 10, 10, 1).toISOString(), 0, now)).toBe(true)
    expect(within(new Date(2026, 10, 9, 23).toISOString(), 0, now)).toBe(false)
    expect(within(new Date(2026, 10, 9, 23).toISOString(), 1, now)).toBe(true)
    expect(within(new Date(2026, 10, 5).toISOString(), 7, now)).toBe(true)
    expect(within(new Date(2026, 10, 3).toISOString(), 7, now)).toBe(false)
    expect(within("", 0, now)).toBe(false)
  })
})
