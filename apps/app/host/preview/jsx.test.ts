// host/preview/jsx.ts: a picked element's attributes read and set where they are written (raea docs/preview.feature PV4d).
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { elementAt, setAt, undo, written } from "./jsx.ts"

const SRC = `export function Row({ gap = 2 }) {
  return (
    <>
      <Mesh3d name="floor" position={[0, -0.05, 0]} visible transform={Transform.fromXyz(0, gap, 0)}>
        <StandardMaterial base_color="#cfc8ba" perceptual_roughness={0.95} />
      </Mesh3d>
      <div style={{ left: 60 }}>Five shapes</div>
    </>
  )
}
`

describe("a picked element's JSX", () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "jsx-")), "row.tsx")

  it("reads each attribute as a control or as code", () => {
    writeFileSync(file, SRC)
    const el = elementAt(file, 4, 7)!
    expect(el.tag).toBe("Mesh3d")
    expect(el.attrs.map((a) => [a.name, a.kind, a.value])).toEqual([
      ["name", "string", "floor"],
      ["position", "vector", [0, -0.05, 0]],
      ["visible", "boolean", true],
      ["transform", "expression", undefined],
    ])
    expect(elementAt(file, 5, 9)!.attrs.map((a) => [a.name, a.kind, a.value])).toEqual([["base_color", "color", "#cfc8ba"], ["perceptual_roughness", "number", 0.95]])
    expect(elementAt(file, 4, 8)).toBeNull()
  })

  it("sets a literal in place, adds one that isn't written, refuses a computed one, and undoes", () => {
    writeFileSync(file, SRC)
    setAt(file, 5, 9, "perceptual_roughness", 0.4)
    setAt(file, 5, 9, "base_color", "#ff0000")
    setAt(file, 4, 7, "position", [1, 2.5, 0])
    setAt(file, 4, 7, "visible", false)
    const el = setAt(file, 7, 7, "title", "A row")
    expect(el.attrs.map((a) => a.name)).toEqual(["style", "title"])
    const text = readFileSync(file, "utf8")
    expect(text).toContain(`<Mesh3d name="floor" position={[1, 2.5, 0]} visible={false} transform={Transform.fromXyz(0, gap, 0)}>`)
    expect(text).toContain(`<StandardMaterial base_color="#ff0000" perceptual_roughness={0.4} />`)
    expect(text).toContain(`<div style={{ left: 60 }} title="A row">Five shapes</div>`)
    expect(() => setAt(file, 4, 7, "transform", 3)).toThrow("computed")
    expect(undo(file)).toBe(true)
    expect(readFileSync(file, "utf8")).not.toContain("title=")
    for (let i = 0; i < 4; i++) undo(file)
    expect(readFileSync(file, "utf8")).toBe(SRC)
    expect(undo(file)).toBe(false)
  })

  it("writes a value as JSX does", () => {
    expect([written(1.5), written("a\"b"), written(true), written([0.1 + 0.2, 1])]).toEqual(["{1.5}", `"a\\"b"`, "{true}", "{[0.3, 1]}"])
  })
})
