import { describe, expect, it } from "vitest"
import { dollied, ownPart, pickNear, placeOf, sees, turned, type Orbit, type Picked } from "./stage"

const O: Orbit = { yaw: 0, pitch: 0, distance: 4, target: [0, 0, 0], free: false }

describe("a free camera's moves", () => {
  it("turns half a turn across the stage's width, a quarter over its height, and stops short of the poles", () => {
    expect(turned(O, -640, 0, 1280, 720).yaw).toBeCloseTo(Math.PI / 2)
    expect(turned(O, 0, 360, 1280, 720).pitch).toBeCloseTo(Math.PI / 4)
    expect(turned(O, 0, 5000, 1280, 720).pitch).toBe(1.5)
    expect(turned(O, 1, 1, 1280, 720).free).toBe(true)
  })
  it("dollies in proportion and never through the target", () => {
    expect(dollied(O, 100).distance).toBeGreaterThan(4)
    expect(dollied(O, -100).distance).toBeLessThan(4)
    expect(dollied({ ...O, distance: 0.05 }, -100000).distance).toBe(0.05)
  })
  it("never dollies out of sight: forty of the scene's radii at most, a kilometre when the radius isn't known", () => {
    let o: Orbit = { ...O, radius: 2 }
    for (let i = 0; i < 40; i++) o = dollied(o, 400)
    expect(o.distance).toBe(80)
    expect(dollied({ ...O, distance: 999 }, 100000).distance).toBe(1000)
  })
  it("is on a point inside the frame's middle, not one at its edge, outside it or behind the camera", () => {
    expect(sees([960, 540], 1920, 1080)).toBe(true)
    expect(sees([200, 120], 1920, 1080)).toBe(true)
    expect(sees([100, 540], 1920, 1080)).toBe(false)
    expect(sees([960, 1050], 1920, 1080)).toBe(false)
    expect(sees([-400, 540], 1920, 1080)).toBe(false)
    expect(sees(null, 1920, 1080)).toBe(false)
  })
})

describe("a key's place in the code", () => {
  it("reads the file, line, column and list index", () => {
    expect(placeOf("shapes.tsx:28:11#2")).toEqual({ file: "shapes.tsx", line: 28, col: 11, index: "2" })
    expect(placeOf("card.tsx:4:7|lab.tsx:8:9")).toEqual({ file: "card.tsx", line: 4, col: 7 })
    expect(placeOf(null)).toBeNull()
  })
})

describe("a pick on the preview's own frame", () => {
  const el = (key: string, more: Partial<Picked> = {}): Picked => ({ kind: "div", key, owner: "", props: {}, text: "", ...more })
  it("selects nothing when it's the frame's background, and the part behind it when there is one", () => {
    expect(ownPart(el("./.raea-view-Nacho-1920x1080.tsx:12:5"))).toBeNull()
    expect(ownPart(el("/p/scenes/.raea-preview-Cubicle-ab12.tsx:8:3#0"))).toBeNull()
    const behind = el("./Nacho.tsx:30:7", { part: true, kind: "mesh" })
    expect(ownPart(el("./.raea-view-Nacho-1920x1080.tsx:12:5", { under: behind }))).toBe(behind)
  })
  it("keeps the piece's own picks, and a model's parts drawn in its view", () => {
    const p = el("./Nacho.tsx:30:7")
    expect(ownPart(p)).toBe(p)
    const model = el("./.raea-view-chair.tsx:22:7", { part: true, kind: "mesh" })
    expect(ownPart(model)).toBe(model)
    expect(ownPart(null)).toBeNull()
  })
})

describe("a click that meets nothing", () => {
  // a cable 3 px wide running across at y = 102..104, and a page element at (500, 500)
  const at = async (x: number, y: number): Promise<Picked | null> => (y >= 102 && y <= 104 ? { part: true, kind: "mesh", owner: "Cable", props: {}, text: "", name: `cable@${x},${y}` } : x === 500 && y === 500 ? { kind: "div", owner: "Card", props: {}, text: "Hi" } : null)
  it("takes the nearest part a ring out, the closer ring first", async () => {
    // 3 px above it: found 4 px out (where on that ring, by its order: right and down first)
    expect((await pickNear(at, 50, 99))?.name).toBe("cable@53,102")
    // 6 px above: not on the 4 px ring, on the 8 px one
    expect((await pickNear(at, 50, 96))?.name).toBe("cable@56,102")
    expect(await pickNear(at, 50, 80)).toBeNull()
  })
  it("keeps what it met when it meets anything, a page element too", async () => {
    expect((await pickNear(at, 500, 500))?.kind).toBe("div")
    expect((await pickNear(at, 20, 103))?.name).toBe("cable@20,103")
  })
})
