import { describe, expect, it } from "vitest"
import { SECTIONS } from "./parts"
import { toneOf } from "./ui"

// The one Settings (11-26): six sections in their order, each detail page named, and colour only past a threshold
describe("settings parts", () => {
  it("has six sections, Account and plan first and Help last", () => {
    expect(SECTIONS).toEqual(["account", "computer", "ai", "workspace", "appearance", "help"])
  })
  it("says nothing about a meter under 80%, amber to 100%, red past", () => {
    expect(toneOf(0.5)).toBeUndefined()
    expect(toneOf(0.85)).toBe("warn")
    expect(toneOf(1)).toBe("fail")
  })
})
