// raea check's scene source on a composition (world.ts sceneOf): its findings as `scene.RULE`, its --only, a verdict on
// a finding handed on, and a composition with no 3D passed over unless the scene's rules or a verdict asked for it
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { finding } from "raea/check"
import { sceneFlags, sceneOf } from "../src/world.ts"

const root = "/p"
const answer = (threeD: boolean) => (calls: string[][]) => (id: string, args: string[]) => {
  calls.push([id, ...args])
  const f = { ...finding("contact.floats", "error", "the cup floats 4 cm over the table", "raea check"), where: { file: path.join(root, "edit.tsx"), goal: null, frames: [0, 1] as [number, number], seconds: null, about: [] } }
  return { report: threeD ? { "3d": true, findings: [f] } : { "3d": false, findings: [] } }
}

describe("the scene source", () => {
  test("each composition's findings as scene.RULE on its file, its flags handed on", () => {
    const calls: string[][] = []
    const s = sceneOf(["edit.tsx", "a.story.ts"], root, ["--frames", "0-30"], undefined, [], answer(true)(calls))
    expect(calls).toEqual([["scene", path.join(root, "edit.tsx"), "--frames", "0-30"]])
    expect(s.findings.map((x) => [x.source, x.where.file])).toEqual([["scene.contact.floats", "edit.tsx"]])
    expect(s.files).toEqual(["edit.tsx"])
  })

  test("--only: scene.RULE runs that rule, another source's ids none of it", () => {
    const calls: string[][] = []
    sceneOf(["edit.tsx"], root, [], ["scene.clearance", "floor"], [], answer(true)(calls))
    sceneOf(["edit.tsx"], root, [], ["notes", "world.text-read"], [], answer(true)(calls))
    expect(calls).toEqual([["scene", path.join(root, "edit.tsx"), "--only", "clearance"]])
  })

  test("no 3D: passed over, unless --only asked for the scene, which breaks the check; so does asking with no composition", () => {
    const calls: string[][] = []
    expect(sceneOf(["edit.tsx"], root, [], undefined, [], answer(false)(calls)).files).toEqual([])
    expect(() => sceneOf(["edit.tsx"], root, [], ["scene"], [], answer(false)(calls))).toThrow("has no 3D")
    expect(() => sceneOf([], root, [], ["scene.lod"], [], answer(true)(calls))).toThrow("name one")
    expect(() => sceneOf(["edit.tsx"], root, [], undefined, [], () => ({ refused: "edit.tsx: no such file" }))).toThrow("no such file")
  })

  test("a composition the world source read whole and saw no 3D in isn't stepped again; asked for, it breaks the check", () => {
    const calls: string[][] = []
    expect(sceneOf(["flat.tsx", "edit.tsx"], root, [], undefined, ["flat.tsx"], answer(true)(calls)).files).toEqual(["edit.tsx"])
    expect(calls).toEqual([["scene", path.join(root, "edit.tsx")]])
    expect(() => sceneOf(["flat.tsx"], root, [], ["scene.contact"], ["flat.tsx"], answer(true)(calls))).toThrow("flat.tsx has no 3D")
    expect(calls.length).toBe(1)
  })

  test("verdicts: --real and --fine (each may repeat) and their sizes handed on; never dropped where no scene rule runs", () => {
    const a = ["edit.tsx", "--only", "scene.faults", "--real", "floats:a|b", "--json", "--fine", "air:c|", "--real", "skate:LeftFoot", "--by", "claude", "--fine-upto", "20"]
    const flags = sceneFlags(a)
    expect(flags).toEqual(["--real", "floats:a|b", "--fine", "air:c|", "--real", "skate:LeftFoot", "--by", "claude", "--fine-upto", "20"])
    const calls: string[][] = []
    sceneOf(["edit.tsx"], root, flags, ["scene.faults"], [], answer(true)(calls))
    expect(calls).toEqual([["scene", path.join(root, "edit.tsx"), ...flags, "--only", "faults"]])
    // a verdict asks for the scene: on a 2D composition, with an --only of no scene rule, or with no composition,
    // it is refused
    expect(() => sceneOf(["edit.tsx"], root, ["--fine", "k"], undefined, [], answer(false)(calls))).toThrow("has no 3D, so a verdict")
    expect(() => sceneOf(["edit.tsx"], root, ["--real", "k"], ["world.text-read"], [], answer(true)(calls))).toThrow("runs no scene rule")
    expect(() => sceneOf([], root, ["--real", "k"], undefined, [], answer(true)(calls))).toThrow("name one")
  })
})
