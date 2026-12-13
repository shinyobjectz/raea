// host/preview/describe.ts and glb.ts: what a file is, from its own text or header (raea docs/preview.feature PV2a).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe as suite, expect, it } from "vitest"
import { describe, proxiesFor, readSource } from "./describe.ts"
import { modelInfo, readModel } from "./glb.ts"

/** A .glb with only its JSON chunk. */
function glb(json: unknown): Buffer {
  let text = JSON.stringify(json)
  while (text.length % 4) text += " "
  const head = Buffer.alloc(20)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + text.length, 8)
  head.writeUInt32LE(text.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  return Buffer.concat([head, Buffer.from(text)])
}

const CHAIR = {
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: "chair", children: [1, 2] }, { name: "seat", mesh: 0 }, { name: "legs", mesh: 1 }],
  meshes: [{ primitives: [{ indices: 0, attributes: { POSITION: 1 } }] }, { primitives: [{ attributes: { POSITION: 2 } }] }],
  accessors: [{ count: 300 }, { count: 120 }, { count: 90 }, { count: 10, max: [2.5] }],
  materials: [{}, {}],
  images: [{}],
  animations: [{ name: "wobble", samplers: [{ input: 3 }] }],
}

suite("a model's header", () => {
  it("counts triangles from indices, or positions without them, and reads the node tree and the clips", () => {
    const m = modelInfo(CHAIR)
    expect(m.triangles).toBe(100 + 30)
    expect(m.vertices).toBe(120 + 90)
    expect(m.nodes).toEqual([{ name: "chair", children: [{ name: "seat", triangles: 100, children: [] }, { name: "legs", triangles: 30, children: [] }] }])
    expect(m.clips).toEqual([{ name: "wobble", seconds: 2.5 }])
    expect([m.meshes, m.materials, m.textures]).toEqual([2, 2, 1])
  })
  it("reads a .glb's JSON chunk and refuses a file that isn't one", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "glb-"))
    writeFileSync(path.join(dir, "chair.glb"), glb(CHAIR))
    expect(readModel(path.join(dir, "chair.glb")).triangles).toBe(130)
    writeFileSync(path.join(dir, "not.glb"), "plain text, long enough to have a header")
    expect(() => readModel(path.join(dir, "not.glb"))).toThrow("not a glb")
  })
})

suite("a source's own text", () => {
  it("says 3D, timed and input from what it imports and calls", () => {
    const s = readSource(`import { Mesh3d } from "raea/mesh"\nimport { useCurrentFrame } from "raea"\nconst f = useCurrentFrame()\nconst m = "media/chair.glb"\n<Video src="media/take.mp4" />`)
    expect(s).toMatchObject({ three: true, timed: true, input: false, models: ["media/chair.glb"], media: ["media/take.mp4"] })
    expect(readSource(`export const Card = ({ title }) => <div>{title}</div>`)).toMatchObject({ three: false, page: true, timed: false })
    expect(readSource(`const { keys } = useInput()`).input).toBe(true)
  })
})

suite("the light copies a thing wants", () => {
  it("follows its weight", () => {
    expect(proxiesFor({ kind: "video", size: [1920, 1080], weight: { bytes: 200 << 20 } })).toEqual(["thumb", "light"])
    expect(proxiesFor({ kind: "video", size: [960, 540], weight: { bytes: 200 << 20 } })).toEqual(["thumb"])
    expect(proxiesFor({ kind: "image", size: [320, 200], weight: { bytes: 20_000 } })).toEqual([])
    expect(proxiesFor({ kind: "image", size: [4000, 3000], weight: { bytes: 20_000 } })).toEqual(["thumb"])
    expect(proxiesFor({ kind: "model", weight: { bytes: 1000, triangles: 400_000 } })).toEqual(["thumb", "lod"])
    expect(proxiesFor({ kind: "sound", weight: { bytes: 1000 } })).toEqual(["peaks"])
  })
})

suite("describe", () => {
  it("describes a component, a composition and a model in a project's folder", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "describe-"))
    mkdirSync(path.join(dir, "media"))
    writeFileSync(path.join(dir, "media/chair.glb"), glb(CHAIR))
    writeFileSync(path.join(dir, "card.tsx"), `import { Mesh3d } from "raea/mesh"\n/** A card. */\nexport function Card({ title = "Hi", size = 2 }: { title?: string; size?: number }) {\n  return <Mesh3d name={title} />\n}\n`)
    writeFileSync(path.join(dir, "promo.tsx"), `import { AbsoluteFill, Composition, registerRoot, useCurrentFrame } from "raea"\nimport { Card } from "./card"\nfunction Promo() { const f = useCurrentFrame(); return <AbsoluteFill><Card title="A" /></AbsoluteFill> }\nregisterRoot(() => <Composition id="promo" component={Promo} width={1280} height={720} fps={30} durationInFrames={90} />)\n`)
    const card = await describe(dir, "card.tsx")
    expect(card).toMatchObject({ kind: "component", space: "3d", timed: false, export: "Card", proxies: ["thumb"] })
    expect(card.props?.map((p) => [p.name, p.kind, p.default])).toEqual([["title", "string", "Hi"], ["size", "number", 2]])
    const promo = await describe(dir, "promo.tsx")
    expect(promo).toMatchObject({ kind: "composition", timed: true, space: "both", includes: { components: ["card"] } })
    const chair = await describe(dir, "media/chair.glb")
    expect(chair).toMatchObject({ kind: "model", timed: true, seconds: 2.5, space: "3d", weight: { triangles: 130 }, proxies: ["thumb"] })
    expect(chair.includes.nodes?.[0].name).toBe("chair")
  })

  it("shows a long text file's first megabyte rather than nothing (a 2.8 MB bake read as no kind of file at all)", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "describe-"))
    writeFileSync(path.join(dir, "small.json"), '{\n  "a": 1\n}\n')
    writeFileSync(path.join(dir, "bake.json"), `${'{"p":[1,2,3]}\n'.repeat(200_000)}`)
    expect(await describe(dir, "small.json")).toMatchObject({ kind: "code", lines: 4 })
    expect((await describe(dir, "small.json")).cut).toBeUndefined()
    const bake = await describe(dir, "bake.json")
    expect(bake).toMatchObject({ kind: "code", cut: true })
    // the lines in its first MB: 1 MiB / 14 bytes a line, and the part line after them
    expect(bake.lines).toBe(Math.floor((1 << 20) / 14) + 1)
  })
})
