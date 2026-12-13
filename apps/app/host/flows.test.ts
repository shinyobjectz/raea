import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { flowPath, graph, open, set } from "./flows"
import { hasRaea } from "./has-raea.ts"

// through the real raea gen (`raea gen comfy view|set`), as the host runs it
const workflow = {
  last_node_id: 3,
  nodes: [
    { id: 1, type: "LoadImage", pos: [0, 0], size: [300, 120], mode: 0, inputs: [], outputs: [{ name: "IMAGE", type: "IMAGE", links: [1] }], widgets_values: ["still.png", "image"] },
    { id: 2, type: "ImageQuantize", pos: [420, 0], size: [300, 120], mode: 0, inputs: [{ name: "image", type: "IMAGE", link: 1 }], outputs: [], widgets_values: [8, "none"] },
    { id: 3, type: "Note", pos: [0, 300], size: [300, 100], mode: 0, inputs: [], outputs: [], widgets_values: ["first try"] },
  ],
  links: [[1, 1, 0, 2, 0, "IMAGE"]],
  groups: [],
}
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex")

test.skipIf(!hasRaea)("a flow opened from this machine lands in the project with its input beside it, and edits go back into it", async () => {
  const src = mkdtempSync(path.join(tmpdir(), "raea-flow-src-"))
  writeFileSync(path.join(src, "texel.json"), JSON.stringify(workflow))
  writeFileSync(path.join(src, "still.png"), PNG)
  const dir = mkdtempSync(path.join(tmpdir(), "raea-flow-"))
  const file = "whiteboards/texel.comfy.json"
  expect(await open(dir, file, path.join(src, "texel.json"))).toEqual({ file, nodes: 3 })
  expect(existsSync(path.join(dir, "whiteboards/texel.inputs/still.png"))).toBe(true)
  const g = await graph(dir, file)
  expect(g.nodes[0].widgets[0]).toEqual({ name: "image", value: "texel.inputs/still.png", at: 0 })
  expect(g.images["1"]?.[0].role).toBe("input")
  expect(g.links).toEqual([{ from: "1", slot: 0, to: "2", input: "image", type: "IMAGE" }])
  await set(dir, file, { widgets: [{ node: "2", name: "colors", value: "4" }], modes: [{ node: "2", mode: "bypass" }], notes: [{ node: "3", text: "second try" }] })
  const saved = JSON.parse(readFileSync(path.join(dir, file), "utf8"))
  expect(saved.nodes[1].widgets_values).toEqual([4, "none"])
  expect(saved.nodes[1].mode).toBe(4)
  expect(saved.nodes[2].widgets_values).toEqual(["second try"])
})

test("only whiteboards/*.comfy.json inside the project", () => {
  expect(() => flowPath("/p", "../x.comfy.json")).toThrow()
  expect(() => flowPath("/p", "whiteboards/x.json")).toThrow()
  expect(flowPath("/p", "whiteboards/x.comfy.json")).toBe("/p/whiteboards/x.comfy.json")
})
