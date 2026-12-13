import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { componentProps, setDefault, setUse } from "./props"

const card = `import { AbsoluteFill } from "raea"

type Props = {
  /** the words on the card */
  title: string
  size?: number
  shadow?: boolean
  align?: "left" | "center" | "right"
  accent?: string
  items?: string[]
}

export default function Card({ title, size = 48, shadow = false, align = "center", accent = "#ff5500" }: Props) {
  return <AbsoluteFill>{title}</AbsoluteFill>
}
`
const piece = `import Card from "./card"
import { Composition, registerRoot } from "raea"

const N = 3
function Piece() {
  return (
    <>
      <Card title="Hello" size={72} />
      <Card title={"It's \\"here\\""} align="left" shadow size={N} />
    </>
  )
}
registerRoot(() => <Composition id="piece" width={1080} height={1920} fps={30} durationInFrames={90} component={Piece} />)
`

function project() {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-props-"))
  writeFileSync(path.join(dir, "card.tsx"), card)
  writeFileSync(path.join(dir, "piece.tsx"), piece)
  return dir
}

describe("component props", () => {
  it("reads each prop's kind, default and comment, and every use's literal values", () => {
    const dir = project()
    const r = componentProps(dir, "card.tsx", ["piece.tsx"])
    expect(r.export).toBe("default")
    expect(r.destructured).toBe(true)
    const by = Object.fromEntries(r.props.map((p) => [p.name, p]))
    expect(by.title).toMatchObject({ kind: "string", optional: false, doc: "the words on the card" })
    expect(by.size).toMatchObject({ kind: "number", default: 48 })
    expect(by.shadow).toMatchObject({ kind: "boolean", default: false })
    expect(by.align).toMatchObject({ kind: "choice", options: ["left", "center", "right"], default: "center" })
    expect(by.accent).toMatchObject({ kind: "color", default: "#ff5500" })
    expect(by.items.kind).toBe("other")
    expect(r.uses).toHaveLength(2)
    expect(r.uses[0]).toMatchObject({ file: "piece.tsx", props: { title: "Hello", size: 72 }, computed: [] })
    expect(r.uses[1]).toMatchObject({ props: { title: `It's "here"`, align: "left", shadow: true }, computed: ["size"] })
  })

  it("writes a new default into the component, and adds one that wasn't there", () => {
    const dir = project()
    setDefault(dir, "card.tsx", "default", "size", 64)
    setDefault(dir, "card.tsx", "default", "title", "Untitled")
    const r = componentProps(dir, "card.tsx", [])
    expect(r.props.find((p) => p.name === "size")?.default).toBe(64)
    expect(r.props.find((p) => p.name === "title")?.default).toBe("Untitled")
  })

  it("writes one use's values as the composition's next version, leaving the last as it was", () => {
    const dir = project()
    const line = componentProps(dir, "card.tsx", ["piece.tsx"]).uses[0].line
    const out = setUse(dir, "card.tsx", "default", { file: "piece.tsx", line }, { size: 96, shadow: true, align: `a "quote"`, title: null })
    expect(out.file).toBe("piece-v2.tsx")
    expect(readFileSync(path.join(dir, "piece.tsx"), "utf8")).toBe(piece)
    const again = componentProps(dir, "card.tsx", ["piece-v2.tsx"]).uses[0]
    expect(again.props).toEqual({ size: 96, shadow: true, align: `a "quote"` })
    // a second save goes past the one that exists
    expect(setUse(dir, "card.tsx", "default", { file: "piece.tsx", line }, { size: 1 }).file).toBe("piece-v3.tsx")
  })

  it("opens the export named after its file when there's no default (part.tsx's Part, not a provider above it)", () => {
    const dir = project()
    writeFileSync(path.join(dir, "part.tsx"), `export const InWorld = ({ n }: { n: number }) => null\nexport function Part({ name }: { name: string }) {\n  return null\n}\n`)
    expect(componentProps(dir, "part.tsx", []).export).toBe("Part")
    writeFileSync(path.join(dir, "lightfx.tsx"), `export function ScreenGlow(_: { t: number }) {\n  return null\n}\nexport function LampGlow({ t }: { t: number }) {\n  return null\n}\n`)
    expect(componentProps(dir, "lightfx.tsx", []).export).toBe("ScreenGlow")
  })

  it("calls none required when the props' type is one it can't read", () => {
    const dir = project()
    writeFileSync(path.join(dir, "glow.tsx"), `import type { ComponentProps } from "react"\nimport { ShaderMesh } from "raea/3d"\nexport function Glow({ shape, uniforms = {}, alpha }: ComponentProps<typeof ShaderMesh>) {\n  return null\n}\n`)
    const r = componentProps(dir, "glow.tsx", [], "Glow")
    expect(r.props.map((p) => [p.name, p.optional])).toEqual([["shape", true], ["uniforms", true], ["alpha", true]])
  })

  it("follows a props type imported from the project: plain fields to set, a rig of points written out for a stand-in", () => {
    const dir = project()
    writeFileSync(path.join(dir, "look.ts"), `export type V3 = [number, number, number]\nexport interface Rig {\n  eye: V3;\n  at: V3;\n  /** mm */\n  lens?: number;\n}\nexport type Frame = { d: number; lens: number }\n`)
    writeFileSync(path.join(dir, "sprite.tsx"), `import type { Rig, Frame as View } from "./look"\nexport function Sprite({ t, camera, view }: { t: number; camera: Rig; view: View }) {\n  return null\n}\n`)
    const by = Object.fromEntries(componentProps(dir, "sprite.tsx", [], "Sprite").props.map((p) => [p.name, p]))
    expect(by.camera).toMatchObject({ kind: "other", type: "Rig", shape: "{ eye: V3; at: V3; lens?: number }" })
    expect(by.view.kind).toBe("fields")
    expect(by.view.fields!.map((f) => f.name)).toEqual(["d", "lens"])
  })

  it("reads an object of plain values as fields, and writes a field's change as the whole object", () => {
    const dir = project()
    writeFileSync(
      path.join(dir, "cam.tsx"),
      `type Look = { tint: string; soft?: boolean }
export function Cam({ view, look = { tint: "#223344" } }: { view: { d: number; lens: number; mode: "orbit" | "fixed" }; look?: Look; at?: [number, number, number] }) {
  return null
}
`,
    )
    writeFileSync(path.join(dir, "shot.tsx"), `import { Cam } from "./cam"\nexport const Shot = () => <Cam view={{ d: 6, lens: 50, mode: "fixed" }} />\n`)
    const r = componentProps(dir, "cam.tsx", ["shot.tsx"], "Cam")
    const by = Object.fromEntries(r.props.map((p) => [p.name, p]))
    // no default: each field seeded as a stand-in would be (a camera 4 m off through a 35 mm lens)
    expect(by.view).toMatchObject({ kind: "fields", optional: false })
    expect(by.view.fields!.map((f) => [f.name, f.kind, f.default])).toEqual([["d", "number", 4], ["lens", "number", 35], ["mode", "choice", "orbit"]])
    // a local alias, its fields seeded from the object default
    expect(by.look).toMatchObject({ kind: "fields", default: { tint: "#223344" } })
    expect(by.look.fields!.map((f) => [f.name, f.kind, f.default])).toEqual([["tint", "color", "#223344"], ["soft", "boolean", false]])
    expect(by.at.kind).toBe("other")
    expect(r.uses[0].props).toEqual({ view: { d: 6, lens: 50, mode: "fixed" } })
    const out = setUse(dir, "cam.tsx", "Cam", { file: "shot.tsx", line: 2 }, { view: { d: 8, lens: 50, mode: "fixed" } })
    expect(componentProps(dir, "cam.tsx", [out.file], "Cam").uses[0].props).toEqual({ view: { d: 8, lens: 50, mode: "fixed" } })
    setDefault(dir, "cam.tsx", "Cam", "view", { d: 3, lens: 24, mode: "orbit" })
    expect(componentProps(dir, "cam.tsx", [], "Cam").props.find((p) => p.name === "view")?.default).toEqual({ d: 3, lens: 24, mode: "orbit" })
  })
})
