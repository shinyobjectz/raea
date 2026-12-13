import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { controlsOf, exampleOf, gamedBy, playOf } from "./compose"

describe("a game's controls", () => {
  it("reads the model's CONTROLS line, keys = what they do", () => {
    expect(controlsOf("ArrowUp ArrowDown = move ; Space = serve")).toEqual([
      { keys: "ArrowUp ArrowDown", does: "move" },
      { keys: "Space", does: "serve" },
    ])
  })

  it("drops the backticks the model puts round keys", () => {
    expect(controlsOf("`← →` = slide your paddle")).toEqual([{ keys: "← →", does: "slide your paddle" }])
  })

  it("drops a control with no keys or nothing it does, and an answer with no line", () => {
    expect(controlsOf("= move ; R =")).toEqual([])
    expect(controlsOf()).toEqual([])
  })
})

describe("a game's example", () => {
  it("is the games guide's tsx block alone", () => {
    const guide = "# Games\n\n## What to do\n\n- machines\n\n## Example: a catch game\n\n```tsx\nconst FW = 1600;\n```\n"
    expect(exampleOf(guide)).toBe("```tsx\nconst FW = 1600;\n```")
  })
})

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
