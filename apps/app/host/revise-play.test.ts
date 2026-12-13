import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { gamedBy, playOf } from "./revise-play"

describe("a revision that games the measure", () => {
  const base = readFileSync(path.join(import.meta.dirname, "redteam/catch/catch.tsx"), "utf8")
  const dead = base.replace(`(held("ArrowRight") ? 16 : 0) - (held("ArrowLeft") ? 16 : 0)`, "0")
  it("is a play rule claimed fixed when only the drawing changed", () => {
    const hop = dead.replace("top: 790,", "top: 790 - (inp.keys.length ? 84 : 0),")
    expect(gamedBy(dead, hop, ["m-answers", "m-colours"])).toEqual(["answers"])
  })
  it("isn't when the step changed, or a constant it reads", () => {
    expect(gamedBy(dead, base, ["m-answers"])).toEqual([])
    expect(gamedBy(base, base.replace("const FW = 1600, FH = 900;", "const FW = 1600, FH = 900;\nconst SPEED = 16;").replace("? 16 : 0) - (held", "? SPEED : 0) - (held"), ["m-answers"])).toEqual([])
    expect(playOf(base.replace("const FW = 1600", "const FW = 1700"))).not.toBe(playOf(base))
  })
})
