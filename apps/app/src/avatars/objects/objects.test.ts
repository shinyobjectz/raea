// raea's objects (docs/avatars.md, Type object): every shape in every material has its rendered strips, they stay
// small, and every look saved before the objects (raea's animals) maps to one, the same for everyone.
import { describe, expect, it } from "vitest"
import { RAEA_ANIMALS, RAEA_OBJECTS, upgradeLook } from "../sdk"
import { FROM_ANIMAL, FROM_TONE, OBJECT_MATERIALS, OBJECT_SHAPES } from "./table"

// every strip, as a data URL: its name and its size
const STRIPS = import.meta.glob<string>("./sprites/*/*.webp", { eager: true, query: "?inline", import: "default" })
const CELLS = ["192", "80"]
// the strips are pictures, which this repository does not hold: a build lays them in (render/render.sh makes them)
const pictured = it.skipIf(Object.keys(STRIPS).length === 0)

describe("raea's objects", () => {
  pictured("has a strip for every shape in every material, at both sizes, and nothing else", () => {
    const want = OBJECT_SHAPES.flatMap((s) => OBJECT_MATERIALS.map((m) => `${s}-${m}.webp`)).sort()
    for (const cell of CELLS) {
      const have = Object.keys(STRIPS).filter((k) => k.startsWith(`./sprites/${cell}/`))
      expect(have.map((k) => k.slice(`./sprites/${cell}/`.length)).sort()).toEqual(want)
    }
    expect(Object.keys(STRIPS)).toHaveLength(want.length * CELLS.length)
  })

  // sixteen materials since 11-14 (3.4 MB): the page loads only the strip each face shows
  pictured("ships its pictures in under 4 MB", () => {
    const bytes = Object.values(STRIPS).reduce((a, url) => a + ((url.length - url.indexOf(",") - 1) * 3) / 4, 0)
    expect(bytes).toBeGreaterThan(500 * 1024)
    expect(bytes).toBeLessThan(4 * 1024 * 1024)
  })

  it("maps each of raea's animals to a shape, and each old tone to its own material", () => {
    expect(Object.keys(FROM_ANIMAL).sort()).toEqual(["bear", "bunny", "cat", "dog", "fox", "frog", "mouse", "owl"])
    for (const s of Object.values(FROM_ANIMAL)) expect(OBJECT_SHAPES).toContain(s)
    expect(Object.keys(FROM_TONE).sort()).toEqual(["butter", "mint", "periwinkle", "rose", "sky", "slate", "snow", "tabby"])
    // each old tone its own material, among the first eight (the second eight came after)
    expect(new Set(Object.values(FROM_TONE)).size).toBe(8)
    expect(Object.values(FROM_TONE).sort()).toEqual(OBJECT_MATERIALS.slice(0, 8).sort())
  })

  it("upgrades a look saved as an animal, and leaves every other look alone", () => {
    expect(upgradeLook({ collection: RAEA_ANIMALS, avatar: "fox", tone: "tabby" })).toEqual({ collection: RAEA_OBJECTS, avatar: "drop", tone: "clay" })
    expect(upgradeLook({ avatar: "owl" })).toEqual({ collection: RAEA_OBJECTS, avatar: "donut" })
    expect(upgradeLook({ collection: RAEA_ANIMALS, avatar: "gone", tone: "bolt" })).toEqual({ collection: RAEA_OBJECTS, avatar: "orb" })
    expect(upgradeLook({ collection: RAEA_OBJECTS, avatar: "pill", tone: "glass" })).toEqual({ collection: RAEA_OBJECTS, avatar: "pill", tone: "glass" })
    const own = { collection: "you/robots", avatar: "bolt", tone: "mint" }
    expect(upgradeLook(own)).toBe(own)
  })
})
