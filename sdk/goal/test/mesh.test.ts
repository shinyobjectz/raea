// raea check on a model (mesh.ts): the mesh source's findings as `mesh.RULE`, its flags handed on, its --only, and its
// refusals breaking the check
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { finding } from "raea/check"
import { meshOf } from "../src/mesh.ts"

const root = "/p"
const said = (calls: string[][]) => (id: string, args: string[]) => {
  calls.push([id, ...args])
  const f = (rule: string) => ({ ...finding(rule, "warn", "its origin is off", "raea check"), where: { file: null, goal: null, frames: null, seconds: null, about: [{ name: "chair.glb" }] } })
  return { report: { files: [args[0]], findings: [f("pivot"), f("triangles")] } }
}

describe("the mesh source", () => {
  test("each model named, its findings as mesh.RULE on its file, a composition or a video left to the others", () => {
    const calls: string[][] = []
    const m = meshOf(["media/chair.glb", "edit.tsx", "out/a.mp4", "media/lamp.FBX"], root, ["--h", "0.8", "--fit", "/p/fit.glb"], undefined, said(calls))
    expect(calls).toEqual([
      ["mesh", path.join(root, "media/chair.glb"), "--h", "0.8", "--fit", "/p/fit.glb"],
      ["mesh", path.join(root, "media/lamp.FBX"), "--h", "0.8", "--fit", "/p/fit.glb"],
    ])
    expect(m.findings.map((x) => [x.source, x.where.file]).slice(0, 2)).toEqual([["mesh.pivot", "media/chair.glb"], ["mesh.triangles", "media/chair.glb"]])
    expect(m.files).toEqual(["media/chair.glb", "media/lamp.FBX"])
  })

  test("--only: mesh.RULE keeps that rule's findings, another source's ids run none of it", () => {
    const calls: string[][] = []
    expect(meshOf(["chair.glb"], root, [], ["mesh.pivot"], said(calls)).findings.map((x) => x.source)).toEqual(["mesh.pivot"])
    expect(meshOf(["chair.glb"], root, [], ["floor"], said(calls)).findings).toEqual([])
    expect(calls.length).toBe(1)
  })

  test("refused (no such model), or asked for with no model: the check breaks, never a silent pass", () => {
    expect(() => meshOf(["chair.glb"], root, [], undefined, () => ({ refused: "chair.glb: no such model" }))).toThrow("no such model")
    expect(() => meshOf(["edit.tsx"], root, [], ["mesh"], said([]))).toThrow("name one")
  })
})
