import { afterEach, expect, it } from "vitest"
import { wordsMode } from "./words.ts"

afterEach(() => void delete process.env.RAEA_LIBRARY_WORDS)

it("a misspelt words mode refuses instead of falling through to whisper-base (B002)", () => {
  process.env.RAEA_LIBRARY_WORDS = "grok"
  expect(() => wordsMode()).toThrow(/isn't a words mode/)
  process.env.RAEA_LIBRARY_WORDS = "0"
  expect(wordsMode()).toBe("off")
})
