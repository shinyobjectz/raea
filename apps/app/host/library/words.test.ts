import { afterEach, expect, it, vi } from "vitest"
import { wordsMode } from "./words.ts"

afterEach(() => void vi.unstubAllEnvs())

it("a misspelt words mode refuses instead of falling through to whisper-base (B002)", () => {
  vi.stubEnv("RAEA_LIBRARY_WORDS", "grok")
  expect(() => wordsMode()).toThrow(/isn't a words mode/)
  vi.stubEnv("RAEA_LIBRARY_WORDS", "0")
  expect(wordsMode()).toBe("off")
})
