// raea check on a composition (world.ts): the world source's findings as `world.ID`, its --only, and a taste line's
// held loudness over the floor's default (docs/direction.feature DR4)
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { finding } from "raea/check"
import { heldOver, worldFacts, worldOf } from "../src/world.ts"

const said = (calls: string[][]) => (id: string, args: string[]) => {
  calls.push([id, ...args])
  const f = { ...finding("n1.1", "error", "the rider leaves the frame", "note 1"), where: { file: null, goal: null, frames: [3, 9] as [number, number], seconds: null, about: [] } }
  return { report: { files: ["/p/edit.tsx"], findings: [f], waits: [{ check: "text-read", file: "/p/edit.tsx", says: "a render" }], renders: ["/p/out/edit.mp4"], asks: ["n1.1 notes/1/n1.ts: failing (1 finding)"] } }
}

describe("the world source in raea check", () => {
  test("its findings are world.ID on the composition, and its render is checked next", () => {
    const calls: string[][] = []
    const w = worldOf(["edit.tsx"], "/p", ["--no-render"], undefined, new Set(["floor"]), said(calls))
    expect(calls).toEqual([["world", "/p/edit.tsx", "--no-render"]])
    expect(w.findings.map((x) => [x.source, x.where.file, x.where.frames])).toEqual([["world.n1.1", "edit.tsx", [3, 9]]])
    expect(w.waits).toEqual([{ check: "world.text-read", file: "edit.tsx", says: "a render" }])
    expect([w.files, w.renders, w.asks.length]).toEqual([["edit.tsx"], ["out/edit.mp4"], 1])
  })

  test("--only: a bare id or world.ID is the source's, a goal check's id runs none of it", () => {
    const calls: string[][] = []
    worldOf(["edit.tsx"], "/p", [], ["n1.1", "world.text-read", "floor"], new Set(["floor"]), said(calls))
    expect(calls[0].slice(-2)).toEqual(["--only", "n1.1,text-read"])
    expect(worldOf(["edit.tsx"], "/p", [], ["floor"], new Set(["floor"]), said(calls)).findings).toEqual([])
    expect(calls.length).toBe(1)
  })

  test("a refusal (no rule has the id) breaks the check", () => {
    expect(() => worldOf(["edit.tsx"], "/p", [], ["nope"], new Set(), () => ({ refused: "--only nope: no rule here has that id" }))).toThrow("no rule here")
  })

  test("a taste line's loudness or stillness on a render holds it, not the floor's default, found or passed", () => {
    const at = (source: string, file: string) => ({ ...finding(source, "error", source), where: { file, goal: null, frames: null, seconds: null, about: [] } })
    const xs = [at("floor.loudness", "out/a.mp4"), at("world.loudness", "out/a.mp4"), at("floor.loudness", "out/b.mp4"), at("floor.frozen", "out/a.mp4"), at("floor.frozen", "out/b.mp4")]
    // a.mp4's loudness held and found too loud; its stillness held and passed (still-max is the floor's frozen)
    const held = [{ rule: "loudness", file: "out/a.mp4" }, { rule: "frozen", file: "out/a.mp4" }]
    expect(heldOver(xs, held).map((x) => `${x.source} ${x.where.file}`)).toEqual(["world.loudness out/a.mp4", "floor.loudness out/b.mp4", "floor.frozen out/b.mp4"])
  })
  test("the source's held rules come back with each render from the project's root", () => {
    const w = worldOf(["edit.tsx"], "/p", [], undefined, new Set(), () => ({ report: { files: ["/p/edit.tsx"], findings: [], held: [{ rule: "frozen", file: "/p/out/edit.mp4" }] } }))
    expect(w.held).toEqual([{ rule: "frozen", file: "out/edit.mp4" }])
  })
})

describe("raea check EDIT.tsx --world", () => {
  const quiet = <T>(f: () => T): T => {
    const [log, err] = [console.log, console.error]
    console.log = console.error = () => {}
    try {
      return f()
    } finally {
      ;[console.log, console.error] = [log, err]
    }
  }
  test("the world source's --world, its flags handed on, a render's path made whole", () => {
    const calls: string[][] = []
    const run = (id: string, args: string[]) => {
      calls.push([id, ...args])
      return { report: { facts: { frame: 3, found: [] } }, lines: ["frame 3 (1080x1920 at 30 fps): 0 of 4 entities"] }
    }
    expect(quiet(() => worldFacts(["e.tsx", "--world", "--frames", "3", "--find", "{}", "--render", "out/a.mp4", "--json"], run))).toBe(0)
    expect(calls[0].slice(0, 2)).toEqual(["world", path.resolve("e.tsx")])
    expect(calls[0].slice(2)).toEqual(["--world", "--frames", "3", "--find", "{}", "--render", path.resolve("out/a.mp4")])
  })
  test("no composition, two, a check's flag, or the source refusing: exit 2, never a silent pass", () => {
    const ok = () => ({ report: { facts: {} }, lines: [] })
    expect(quiet(() => worldFacts(["--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "b.tsx", "--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.mp4", "--world"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "--world", "--at", "render"], ok))).toBe(2)
    expect(quiet(() => worldFacts(["a.tsx", "--world"], () => ({ refused: "a.tsx: no such file" })))).toBe(2)
  })
})
