import { describe, expect, it } from "vitest"
import { world } from "@/model/data"
import type { LookItem } from "@/model/types"
import { describeEdit, editedBox, gradeFilter, lineage, partAt } from "./adjust"

const forum = world.items.find((i) => i.id === "i-forum-1") as LookItem
const parts = forum.parts!

describe("picking parts of a raea frame", () => {
  it("picks the deepest part under the pointer, never a root", () => {
    expect(partAt(parts, 0.5, 0.4)?.name).toBe("Fire")
    expect(partAt(parts, 0.42, 0.3)?.name).toBe("Column 2")
    // open sky: only the roots hold it, and a root is the whole frame
    expect(partAt(parts, 0.95, 0.6)?.kind).toBe("group")
  })

  it("names a part by its path through the tree", () => {
    const col = parts.find((p) => p.id === "column-2")!
    expect(lineage(col, parts).map((p) => p.name)).toEqual(["World", "Columns", "Column 2"])
  })

  it("moves in frame fractions and says it in composition pixels", () => {
    const card = parts.find((p) => p.id === "title-card")!
    const e = { dx: -0.1, dy: 0.05, scale: 1, opacity: 1 }
    expect(editedBox(card, e)[0]).toBeCloseTo(card.box[0] - 0.1)
    expect(describeEdit(card, e)).toBe("Title card: move −192, +54 px")
  })

  it("scales about the centre", () => {
    const card = parts.find((p) => p.id === "title-card")!
    const [x, , w] = editedBox(card, { dx: 0, dy: 0, scale: 2, opacity: 1 })
    expect(x + w / 2).toBeCloseTo(card.box[0] + card.box[2] / 2)
  })

  it("leaves the picture alone at defaults", () => {
    expect(gradeFilter({})).toBeUndefined()
    expect(gradeFilter({ exposure: 1, contrast: 10 })).toBe("brightness(2.000) contrast(1.1)")
  })
})
