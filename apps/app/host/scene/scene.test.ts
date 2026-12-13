// The scene inspector's writes into a scene's code (raea docs/scene-feed.feature SF4, SF6, SF7): where a part stands,
// a part drawn in, a motion key moved.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { undo } from "../preview/jsx.ts"
import { drawAt, removeAt } from "./draw.ts"
import { motionAt, setKey } from "./motion.ts"
import { eulerOf, placeAt, placementAt, quatOf } from "./place.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-scene-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const SCENE = `import { AbsoluteFill, useCurrentFrame } from "raea";
import { Cuboid, Mesh3d } from "raea/mesh";
import { Transform } from "raea/transform";

function Room() {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Mesh3d name="floor" transform={Transform.fromXyz(0, -0.05, 0)}>
        <Cuboid half_size={[7, 0.05, 3]} />
      </Mesh3d>
      <Mesh3d name="crate" transform={Transform.fromXyz(1, 0.5, 2).withRotation(Quat.fromEuler("XYZ", 0, 0.5, 0)).withScale(2)}>
        <Cuboid half_size={[0.5, 0.5, 0.5]} />
      </Mesh3d>
      <Mesh3d name="spinner" transform={Transform.fromXyz(f * 0.1, 1, 0)}>
        <Cuboid />
      </Mesh3d>
      <Mesh3d name="lamp" transform={Transform.fromXyz(4, 8, 6).lookingAt([0, 0, 0])} />
      <Mesh name="ball" position={[0, 1, 0]} animate={{ x: track({ 0: -2, 30: 0, 60: 2 }), y: { 0: 1, 30: 2 } }} />
      <Mesh name="bare" />
      <Mesh3d name="plain" />
    </AbsoluteFill>
  );
}
`
const scene = (name: string, text = SCENE) => {
  const file = path.join(dir, name)
  writeFileSync(file, text)
  return file
}
/** line and column (from 1) of the element named `name` */
const at = (file: string, name: string): [number, number] => {
  const lines = readFileSync(file, "utf8").split("\n")
  const i = lines.findIndex((l) => l.includes(`name="${name}"`))
  return [i + 1, lines[i].indexOf("<") + 1]
}

describe("where a part stands", () => {
  test("a Transform chain reads as numbers, each channel its own", () => {
    const f = scene("read.tsx")
    const p = placementAt(f, ...at(f, "crate"))!
    expect(p.form).toBe("transform")
    expect(p.position.value).toEqual([1, 0.5, 2])
    expect(p.rotation.value).toEqual([0, 0.5, 0])
    expect(p.scale.value).toEqual([2, 2, 2])
  })
  test("a channel worked out in code is its code, the rest still numbers", () => {
    const f = scene("computed.tsx")
    const spin = placementAt(f, ...at(f, "spinner"))!
    expect(spin.position.code).toContain("f * 0.1")
    expect(spin.position.value).toBeUndefined()
    expect(spin.scale).toEqual({})
    const lamp = placementAt(f, ...at(f, "lamp"))!
    expect(lamp.position.value).toEqual([4, 8, 6])
    expect(lamp.rotation.code).toContain("lookingAt")
  })
  test("a move rewrites only the position, in the chain it is in", () => {
    const f = scene("move.tsx")
    placeAt(f, ...at(f, "crate"), { position: [3, 0.5, -1] })
    const line = readFileSync(f, "utf8").split("\n").find((l) => l.includes('name="crate"'))!
    expect(line).toContain('transform={Transform.fromXyz(3, 0.5, -1).withRotation(Quat.fromEuler("XYZ", 0, 0.5, 0)).withScale(2)}')
  })
  test("a turn and a scale are added to a chain that has none, before nothing it would break", () => {
    const f = scene("turn.tsx")
    placeAt(f, ...at(f, "floor"), { rotation: [0, 1, 0], scale: [1, 2, 1] })
    const line = readFileSync(f, "utf8").split("\n").find((l) => l.includes('name="floor"'))!
    expect(line).toContain('Transform.fromXyz(0, -0.05, 0).withRotation(Quat.fromEuler("XYZ", 0, 1, 0)).withScale([1, 2, 1])')
    // Quat wasn't imported: it is now, beside Transform
    expect(readFileSync(f, "utf8")).toContain('import { Transform, Quat } from "raea/transform";')
  })
  test("a computed channel is refused, and a camera's lookingAt stays last when it moves", () => {
    const f = scene("refuse.tsx")
    expect(() => placeAt(f, ...at(f, "spinner"), { position: [0, 0, 0] })).toThrow(/computed/)
    expect(() => placeAt(f, ...at(f, "lamp"), { rotation: [0, 0, 0] })).toThrow(/computed/)
    placeAt(f, ...at(f, "lamp"), { position: [1, 2, 3] })
    expect(readFileSync(f, "utf8")).toContain("Transform.fromXyz(1, 2, 3).lookingAt([0, 0, 0])")
  })
  test("position, rotation and scale props are written as props; a part with none gets its tag's form", () => {
    const f = scene("props.tsx")
    placeAt(f, ...at(f, "ball"), { position: [1, 1, 1], scale: [2, 2, 2] })
    expect(readFileSync(f, "utf8")).toMatch(/<Mesh name="ball" position=\{\[1, 1, 1\]\} animate=\{.*\} scale=\{2\} \/>/)
    placeAt(f, ...at(f, "bare"), { rotation: [0, 0.25, 0] })
    expect(readFileSync(f, "utf8")).toContain('<Mesh name="bare" rotation={[0, 0.25, 0]} />')
    const r = placeAt(f, ...at(f, "plain"), { position: [0, 2, 0] })
    expect(readFileSync(f, "utf8")).toContain('<Mesh3d name="plain" transform={Transform.fromXyz(0, 2, 0)} />')
    expect(r.shift).toBe(0)
  })
  test("an import added above moves the part's stamp down, and says by how much", () => {
    const f = scene("shift.tsx", SCENE.replace('import { Transform } from "raea/transform";\n', ""))
    const [line, col] = at(f, "plain")
    const r = placeAt(f, line, col, { position: [0, 2, 0] })
    expect(r.shift).toBe(1)
    expect(at(f, "plain")).toEqual([line + 1, col])
    expect(readFileSync(f, "utf8")).toContain('import { Transform } from "raea/transform";')
  })
  test("Undo puts the file back", () => {
    const f = scene("undo.tsx")
    placeAt(f, ...at(f, "crate"), { position: [9, 9, 9] })
    expect(undo(f)).toBe(true)
    expect(readFileSync(f, "utf8")).toBe(SCENE)
  })
  test("Euler angles survive the trip through a quaternion", () => {
    for (const e of [[0.3, -0.7, 1.2], [0, 1.5, 0], [-2, 0.1, 0.4]] as [number, number, number][]) {
      const back = eulerOf(quatOf(e))
      const [a, b] = [quatOf(e), quatOf(back)]
      // the same rotation (a quaternion and its negative are one)
      const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
      expect(d).toBeGreaterThan(0.99999)
    }
  })
})

describe("a part drawn in", () => {
  test("goes after the part it was drawn on, among the scene's own parts, with its imports", () => {
    const f = scene("draw.tsx")
    const made = drawAt(f, ...at(f, "floor"), { shape: "box", base: [2, 0, 1], size: [1, 0.5, 2] })
    const text = readFileSync(f, "utf8")
    expect(made.name).toBe("box")
    expect(text).toContain('<Mesh3d name="box" transform={Transform.fromXyz(2, 0.25, 1)}>\n        <Cuboid half_size={[0.5, 0.25, 1]} />\n        <StandardMaterial base_color="#9aa1ab" perceptual_roughness={0.8} />\n      </Mesh3d>')
    expect(text).toContain('import { StandardMaterial } from "raea/pbr";')
    // where it says it wrote it is where it is
    expect(at(f, "box")).toEqual([made.line, made.col])
    // the crate is still after it
    expect(text.indexOf('name="box"')).toBeLessThan(text.indexOf('name="crate"'))
    expect(text.indexOf('name="floor"')).toBeLessThan(text.indexOf('name="box"'))
  })
  test("a part drawn on something inside another part goes beside the outer one; names stay their own", () => {
    const f = scene("draw2.tsx")
    const lines = readFileSync(f, "utf8").split("\n")
    const cub = lines.findIndex((l) => l.includes("<Cuboid half_size={[7"))
    drawAt(f, cub + 1, lines[cub].indexOf("<") + 1, { shape: "sphere", base: [0, 0, 0], size: [1, 1, 1] })
    drawAt(f, 0, 0, { shape: "sphere", base: [0, 0, 0], size: [1, 1, 1] })
    const text = readFileSync(f, "utf8")
    expect(text).toContain('<Mesh3d name="sphere" transform={Transform.fromXyz(0, 0.5, 0)}>\n        <Sphere radius={0.5} />')
    expect(text).toContain('name="sphere-1"')
    expect(text).toMatch(/import \{ Cuboid, Mesh3d, Sphere \} from "raea\/mesh";/)
  })
  test("and is taken out again whole", () => {
    const f = scene("remove.tsx")
    const made = drawAt(f, ...at(f, "floor"), { shape: "cone", base: [0, 0, 0], size: [1, 1, 1] })
    removeAt(f, made.line, made.col)
    expect(readFileSync(f, "utf8")).not.toContain("Cone radius")
    expect(readFileSync(f, "utf8")).toContain('name="crate"')
  })
})

describe("a motion's keys", () => {
  test("are read from track() and from plain keys", () => {
    const f = scene("motion.tsx")
    const m = motionAt(f, ...at(f, "ball"))!
    expect(m.tracks.x?.keys).toEqual([[0, -2], [30, 0], [60, 2]])
    expect(m.tracks.y?.keys).toEqual([[0, 1], [30, 2]])
    expect(m.tracks.z).toBeUndefined()
    expect(motionAt(f, ...at(f, "crate"))!.why).toMatch(/no declared motion/)
  })
  test("a key is moved where it is written, and one is added in frame order", () => {
    const f = scene("keys.tsx")
    setKey(f, ...at(f, "ball"), 30, { x: 0.75, y: 3 })
    expect(readFileSync(f, "utf8")).toContain("animate={{ x: track({ 0: -2, 30: 0.75, 60: 2 }), y: { 0: 1, 30: 3 } }}")
    const m = setKey(f, ...at(f, "ball"), 45, { x: 1.5 })
    expect(m.tracks.x?.keys).toEqual([[0, -2], [30, 0.75], [45, 1.5], [60, 2]])
    expect(setKey(f, ...at(f, "ball"), 90, { y: 0 }).tracks.y?.keys).toEqual([[0, 1], [30, 3], [90, 0]])
  })
  test("an axis no track moves is refused; a frame's keys are removed, never an axis's last", () => {
    const f = scene("keys2.tsx")
    expect(() => setKey(f, ...at(f, "ball"), 30, { z: 1 })).toThrow(/isn't moved by keys/)
    const m = setKey(f, ...at(f, "ball"), 30, {}, true)
    expect(m.tracks.x?.keys).toEqual([[0, -2], [60, 2]])
    expect(m.tracks.y?.keys).toEqual([[0, 1]])
    expect(setKey(f, ...at(f, "ball"), 0, {}, true).tracks.y?.keys).toEqual([[0, 1]])
  })
})
