// The icon picker's emoji search (board-simple emojipick.js; Shane 11-28: "I shouldn't have to know an https link to
// just select from and search an emoji library"): by name and by the words people use, every word typed counting.
import { expect, test } from "bun:test"
import { GROUPS } from "../emojidata.js"
import { search } from "../emojipick.js"

const groups = GROUPS.map((g: { name: string; list: string }) => ({ name: g.name, list: g.list.split("\n").map((l) => { const [e, n, k] = l.split("\t"); return { e, n, w: ` ${n.toLowerCase()} ${k ?? ""}` } }) }))
const found = (q: string) => search(groups, q).map((x: { e: string }) => x.e)

test("the whole library is there, in Unicode's groups", () => {
  expect(groups.map((g: { name: string }) => g.name)).toEqual(["Smileys", "People", "Nature", "Food", "Travel", "Activities", "Objects", "Symbols", "Flags"])
  expect(groups.reduce((n: number, g: { list: unknown[] }) => n + g.list.length, 0)).toBeGreaterThan(1800)
})

test("by name, by the words people use, and by the start of a word", () => {
  expect(found("lotion")[0]).toBe("🧴")
  expect(found("rocket")[0]).toBe("🚀")
  expect(found("fire")).toContain("🔥")
  expect(found("happy")).toContain("😀") // a keyword, not its name
  expect(found("pizz")[0]).toBe("🍕") // the start of a word
  expect(found("red heart")).toContain("❤️") // every word counts
  expect(found("qwxz")).toEqual([])
})

test("a name that starts with what's typed comes first", () => {
  expect(found("cat")[0]).toBe("🐈")
  expect(found("car").slice(0, 10)).toContain("🚗") // the word itself (a keyword of the automobile) before carrot and card
  expect(found("car").indexOf("🥕")).toBeGreaterThan(found("car").indexOf("🚗"))
})
