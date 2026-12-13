import { describe, expect, it } from "vitest"
import { ancestorsOf, cantNest, chainsBelow, childrenOf, descendantsOf, isWithin, topLevel } from "./tree"

// a client with two campaigns, one with a cut-down; a show on its own; a project in another workspace
const P = [
  { id: "sunmelt", parent: undefined },
  { id: "summer", parent: "sunmelt" },
  { id: "summer-15s", parent: "summer" },
  { id: "winter", parent: "sunmelt" },
  { id: "show" },
  { id: "elsewhere", workspace: "w-2" },
]

describe("projects inside projects", () => {
  it("names each project below one by the chain that leads to it, depth first; null walks them all", () => {
    const named = P.map((p) => ({ ...p, name: p.id }))
    const chains = (id: string | null) => chainsBelow(id, named).map((c) => c.chain.join(" › "))
    expect(chains("sunmelt")).toEqual(["summer", "summer › summer-15s", "winter"])
    expect(chains("summer-15s")).toEqual([])
    expect(chains(null)).toEqual(["sunmelt", "sunmelt › summer", "sunmelt › summer › summer-15s", "sunmelt › winter", "show", "elsewhere"])
  })

  it("knows each project's children, everything below it, and what it's inside", () => {
    expect(childrenOf("sunmelt", P).map((p) => p.id)).toEqual(["summer", "winter"])
    expect(descendantsOf("sunmelt", P)).toEqual(["summer", "winter", "summer-15s"])
    expect(ancestorsOf("summer-15s", P)).toEqual(["summer", "sunmelt"])
    expect(isWithin("summer-15s", "sunmelt", P)).toBe(true)
    expect(isWithin("show", "sunmelt", P)).toBe(false)
  })
  it("the top level is what has no parent here: a parent that's archived or gone leaves its child on top", () => {
    expect(topLevel(P).map((p) => p.id)).toEqual(["sunmelt", "show", "elsewhere"])
    expect(topLevel(P.filter((p) => p.id !== "sunmelt")).map((p) => p.id)).toEqual(["summer", "winter", "show", "elsewhere"])
  })
  it("refuses a nest that loops, crosses workspaces, or names nothing", () => {
    expect(cantNest("summer", "show", P)).toBeNull()
    expect(cantNest("summer", null, P)).toBeNull()
    expect(cantNest("sunmelt", "summer-15s", P)).toMatch(/inside sunmelt already/)
    expect(cantNest("show", "show", P)).toMatch(/itself/)
    expect(cantNest("show", "elsewhere", P)).toMatch(/different workspaces/)
    expect(cantNest("show", "nope", P)).toMatch(/isn't here/)
  })
  it("a loop in the data is walked once, not forever", () => {
    const loop = [{ id: "a", parent: "b" }, { id: "b", parent: "a" }]
    expect(descendantsOf("a", loop)).toEqual(["b"])
    expect(ancestorsOf("a", loop)).toEqual(["b"])
  })
})

describe("a parent's feed", () => {
  it("takes in its subprojects' work, and nothing else's", async () => {
    const { inProject } = await import("./rules")
    const feed = { id: "f", project: "sunmelt", name: "All" }
    const item = (project: string) => ({ project }) as never
    expect(inProject(feed, item("summer-15s"), P)).toBe(true)
    expect(inProject(feed, item("sunmelt"), P)).toBe(true)
    expect(inProject(feed, item("show"), P)).toBe(false)
    expect(inProject({ ...feed, project: "summer-15s" }, item("sunmelt"), P)).toBe(false)
  })
})
