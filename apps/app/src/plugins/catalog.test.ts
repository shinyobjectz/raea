import { describe, expect, it } from "vitest"
import { filter, PLUGINS } from "./catalog"

describe("plugins catalog", () => {
  it("finds a plugin by its name, its words or its category, every word counting", () => {
    expect(filter(PLUGINS, "fal", "all").map((p) => p.id)).toEqual(["fal"])
    expect(filter(PLUGINS, "voice", "all").map((p) => p.id)).toEqual(["fish", "elevenlabs"])
    expect(filter(PLUGINS, "google drive", "all").map((p) => p.id)).toEqual(["drive"])
    expect(filter(PLUGINS, "", "compute").map((p) => p.id)).toEqual(["modal", "comfy"])
    expect(filter(PLUGINS, "drive", "social")).toEqual([])
  })

})
