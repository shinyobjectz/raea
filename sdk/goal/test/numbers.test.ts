import { test, expect } from "bun:test"
import { asDigits, numbersOf } from "../src/packs/numbers.ts"

test("numbers said in words read as digits (12-05, Dutch run 9: \"twenty four seven\" captioned \"24-7\")", () => {
  expect(numbersOf(["twenty", "four", "seven"])).toEqual(["24", "7"])
  expect(numbersOf(["one", "hundred", "forty", "nine"])).toEqual(["149"])
  expect(numbersOf(["one", "thousand"])).toEqual(["1000"])
  expect(numbersOf(["nineteen"])).toEqual(["19"])
  const w = (text: string, start: number) => ({ text, start, end: start + 0.2 })
  const got = asDigits([w("it's", 0), w("twenty", 1), w("four", 1.2), w("seven", 1.4), w("virtual", 2)])
  expect(got.map((x) => x.text)).toEqual(["it's", "24 7", "virtual"])
  expect(got[1].end).toBeCloseTo(1.6)
  expect(asDigits([w("a", 0), w("hundred", 0.2), w("and", 0.4), w("forty-nine", 0.6), w("bucks.", 1)]).map((x) => x.text)).toEqual(["149", "bucks."])
  expect(asDigits([w("I", 0), w("want", 0.2), w("a", 0.4), w("dog", 0.6)]).map((x) => x.text)).toEqual(["I", "want", "a", "dog"])
  expect(asDigits([w("One", 0), w("more", 0.2)]).map((x) => x.text)).toEqual(["1", "more"])
})

test("a caption in words and one in digits both match what's heard", async () => {
  const { digitsIn } = await import("../src/packs/numbers.ts")
  const { letters } = await import("../src/packs/captions.ts")
  const heard = (await import("../src/packs/numbers.ts")).asDigits([{ text: "One", start: 0, end: 0.2 }, { text: "more", start: 0.2, end: 0.4 }]).map((w) => letters(w.text)).join("")
  expect(letters(digitsIn("One more"))).toBe(heard)
  expect(letters(digitsIn("it's 24-7"))).toBe(letters(digitsIn("it's twenty-four seven")))
})
