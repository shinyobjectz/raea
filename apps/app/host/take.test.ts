import { describe, expect, it } from "vitest"
import { wordsOf } from "./take"

const w = (text: string, start: number, end: number) => ({ text, start, end })

describe("a take's words", () => {
  it("joins Parakeet's tokens into words, splitting a number from the word before it", () => {
    const words = wordsOf([w(" just", 1, 1.2), w("2", 1.3, 1.4), w("%", 1.4, 1.5), w(" of", 1.6, 1.7), w(" cre", 1.8, 1.9), w("ative", 1.9, 2.1)])
    expect(words.map((x) => x.text)).toEqual(["just", "2%", "of", "creative"])
  })
})
