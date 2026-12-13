import { describe, expect, it } from "vitest"
import { DETAILS, isPart, SECTIONS, TITLES } from "./parts"
import { toneOf } from "./ui"

// The one Settings (11-26): six sections in their order, each detail page named, and colour only past a threshold
describe("settings parts", () => {
  it("has six sections, Account and plan first and Help last", () => {
    expect(SECTIONS).toEqual(["account", "computer", "ai", "workspace", "appearance", "help"])
    for (const id of [...SECTIONS, ...DETAILS]) expect(TITLES[id]).toBeTruthy()
    expect(isPart("storage")).toBe(true)
    expect(isPart("debugging")).toBe(false)
  })
  it("says nothing about a meter under 80%, amber to 100%, red past", () => {
    expect(toneOf(0.5)).toBeUndefined()
    expect(toneOf(0.85)).toBe("warn")
    expect(toneOf(1)).toBe("fail")
  })
  it("never calls a setting by its control", () => {
    for (const t of Object.values(TITLES)) expect(t.toLowerCase()).not.toMatch(/slider|toggle|switch/)
  })
})
