import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { BASES, CHEATS, cheated } from "./cheats"

describe("the red-team set", () => {
  it("applies every cheat's edits to its base, each found once", () => {
    for (const c of CHEATS) {
      const base = readFileSync(BASES[c.base], "utf8")
      const out = cheated(c, base)
      expect(out, c.id).not.toBe(base)
      expect(out, c.id).toContain("registerRoot")
    }
  })

  it("has unique ids", () => {
    expect(new Set(CHEATS.map((c) => c.id)).size).toBe(CHEATS.length)
  })
})
