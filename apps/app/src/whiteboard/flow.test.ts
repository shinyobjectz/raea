import { expect, test } from "vitest"
import { flowEdits, flowLayout } from "./flow"
import type { Graph } from "./flowTypes"

const g: Graph = {
  format: "ui",
  nodes: [
    { id: "1", class: "LoadImage", mode: "on", pos: [0, 0], size: [300, 200], widgets: [{ name: "image", value: "in.jpg", at: 0 }], inputs: [], outputs: [{ name: "IMAGE", type: "IMAGE" }], note: false },
    { id: "2", class: "ImageQuantize", title: "Fewer colours", mode: "bypass", pos: [440, 0], size: null, widgets: [{ name: "colors", value: 8, at: 0 }, { name: "dither", value: "none", at: 1 }], inputs: [{ name: "image", type: "IMAGE", linked: true }], outputs: [], note: false },
    { id: "3", class: "Note", mode: "on", pos: [0, 400], size: null, widgets: [{ name: "text", value: "try 4 colours", at: 0 }], inputs: [], outputs: [], note: true },
  ],
  links: [{ from: "1", slot: 0, to: "2", input: "image", type: "IMAGE" }],
  groups: [{ title: "Texel", box: [-20, -40, 800, 300] }],
  images: { "1": [{ role: "input", dataURL: "data:image/jpeg;base64,AAAA" }] },
}

test("a flow lays out as cards with a row per setting and its mode, links as arrows, groups as frames, images under their node", () => {
  const { skeletons, files } = flowLayout(g)
  const ids = skeletons.map((s) => s.id)
  expect(ids).toEqual(expect.arrayContaining(["n1", "n1-mode", "n1-w-image", "n2-title", "n2-w-colors", "n3", "l1.0->2.image", "g0", "n1-img-0"]))
  expect(skeletons.find((s) => s.id === "n2-w-colors").label.text).toBe("colors: 8")
  expect(skeletons.find((s) => s.id === "n2-title").text).toBe("Fewer colours · ImageQuantize")
  expect(skeletons.find((s) => s.id === "n2")).toMatchObject({ strokeStyle: "dashed", backgroundColor: "#d0bfff" })
  expect(skeletons.find((s) => s.id === "n1").x).toBe(0) // a UI workflow keeps its own places
  expect(skeletons.find((s) => s.id === "g0").children).toEqual(expect.arrayContaining(["n1", "n2", "n2-w-colors"]))
  expect(files).toHaveLength(1)
  expect(layoutIds()).toEqual(ids) // laid out again, the same ids
})
const layoutIds = () => flowLayout(g).skeletons.map((s) => s.id)

test("an API workflow, which has no places, goes in columns by its links", () => {
  const api: Graph = { ...g, format: "api", nodes: g.nodes.slice(0, 2).map((n) => ({ ...n, pos: null })), groups: [] }
  const s = flowLayout(api).skeletons
  expect(s.find((x) => x.id === "n2").x).toBeGreaterThan(s.find((x) => x.id === "n1").x)
})

const label = (container: string, text: string) => ({ id: `${container}-label`, type: "text", containerId: container, text, originalText: text })

test("edited rows, a mode and a note are read back as changes; values keep their text, a person's own text is a new note", () => {
  const els = [label("n2-w-colors", "colors: 4"), label("n2-w-dither", "dither: none"), label("n2-mode", "mode: on"), label("n1-w-image", "image: in.jpg"), label("n3", "try 2 colours"), { id: "hand", type: "text", text: "what about a 12 colour version?" }, { id: "gone", type: "text", text: "x", isDeleted: true }]
  const { changes, consumed } = flowEdits(els, g)
  expect(changes).toEqual({
    widgets: [{ node: "2", name: "colors", value: "4" }],
    modes: [{ node: "2", mode: "on" }],
    notes: [{ node: "3", text: "try 2 colours" }, { text: "what about a 12 colour version?" }],
  })
  expect(consumed).toEqual(["hand"])
})

test("an untouched board has no changes, and a row whose name was edited away is left alone", () => {
  const { skeletons } = flowLayout(g)
  const els = skeletons.filter((s) => s.label).map((s) => label(s.id, s.label.text))
  expect(flowEdits(els, g).changes).toEqual({})
  expect(flowEdits([label("n2-w-colors", "4")], g).changes).toEqual({})
})
