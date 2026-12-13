import { expect, test } from "vitest"
import { drawnParts } from "./AssetPreview"

test("a model's parts: what draws, its bones and empty groups folded away", () => {
  const bone = (name: string, children: { name: string; children: never[] }[] = []) => ({ name, children })
  const nodes = [
    { name: "body", triangles: 27420, children: [] },
    bone("skeleton", [bone("root", [bone("pelvis.L"), bone("pelvis.R")] as never)] as never),
    { name: "Chair", children: [{ name: "Seat", triangles: 400, children: [] }, bone("empty")] },
  ]
  expect(drawnParts(nodes as never)).toEqual([
    { name: "body", triangles: 27420, children: [] },
    { name: "Chair", children: [{ name: "Seat", triangles: 400, children: [] }] },
  ])
})
