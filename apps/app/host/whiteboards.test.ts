import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { boardPath, merge, read, write } from "./whiteboards"

const project = () => mkdtempSync(path.join(tmpdir(), "raea-wb-"))
const PNG = "data:image/png;base64," + Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString("base64")
const el = (id: string, version: number, extra: Record<string, unknown> = {}) => ({ id, type: "rectangle", version, versionNonce: 1, ...extra })

test("a board is an .excalidraw file whose images are files beside it, not base64", async () => {
  const dir = project()
  await write(dir, "whiteboards/act-one.excalidraw", { elements: [el("a", 1)], files: { f1: { id: "f1", mimeType: "image/png", dataURL: PNG } } })
  const json = JSON.parse(readFileSync(path.join(dir, "whiteboards/act-one.excalidraw"), "utf8"))
  expect(json.type).toBe("excalidraw")
  expect(json.files.f1).toEqual({ id: "f1", mimeType: "image/png", path: "act-one.files/f1.png" })
  expect(JSON.stringify(json)).not.toContain("base64")
  expect(existsSync(path.join(dir, "whiteboards/act-one.files/f1.png"))).toBe(true)
  // read back for the page: data URLs again
  const back = await read(dir, "whiteboards/act-one.excalidraw")
  expect(back?.files.f1.dataURL).toBe(PNG)
  expect(back?.elements.map((e) => e.id)).toEqual(["a"])
})

test("two saves merge by id and version, neither dropping the other's work", async () => {
  const dir = project()
  const f = "whiteboards/b.excalidraw"
  await write(dir, f, { elements: [el("a", 1), el("b", 1)], files: {} })
  // a person moved a; an agent added c from the older copy (its a is version 1)
  await write(dir, f, { elements: [el("a", 2, { x: 50 }), el("b", 1)], files: {} })
  await write(dir, f, { elements: [el("a", 1), el("b", 1), el("c", 1)], files: {} })
  const back = await read(dir, f)
  expect(back?.elements.map((e) => [e.id, e.version])).toEqual([["a", 2], ["b", 1], ["c", 1]])
  expect(back?.elements[0].x).toBe(50)
})

test("a tie in version goes to the lower nonce, as Excalidraw reconciles", () => {
  expect(merge([el("a", 3, { versionNonce: 9, n: "x" })], [el("a", 3, { versionNonce: 2, n: "y" })])[0].n).toBe("y")
})

test("only whiteboards/*.excalidraw inside the project", () => {
  expect(() => boardPath("/p", "../x.excalidraw")).toThrow()
  expect(() => boardPath("/p", "whiteboards/../../x.excalidraw")).toThrow()
  expect(() => boardPath("/p", "brief.brief")).toThrow()
  expect(boardPath("/p", "whiteboards/a.excalidraw")).toBe("/p/whiteboards/a.excalidraw")
})

test("no file yet reads as null", async () => {
  expect(await read(project(), "whiteboards/none.excalidraw")).toBeNull()
})
