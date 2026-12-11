// One finding shape (engine/core/facts finding.rs): its id is the same as Rust's for the same fault, and the flat shape
// raea wrote before (a farm on an older raea, an old manifest) reads as this one and back.
import { expect, test } from "bun:test"
import { finding, findingId, readFinding } from "raea/check"

test("an id is the same wherever the fault moves, and the same as raea-core-facts' id_of", () => {
  const about = [{ name: "rider", key: "scene.tsx:12:5" }, { name: "seat" }]
  // the ids finding.rs's an_id_is_the_same_wherever_the_fault_moves_and_the_same_as_typescripts holds
  expect(finding("clips", "error", "4 cm in", "x", { about }).id).toBe("clips#31e825")
  expect(finding("clips", "error", "6 cm in", "x", { about, frames: [40, 50] }).id).toBe("clips#31e825")
  expect(findingId("loudness", "out/a.mp4", [], "too loud: −9 LUFS")).toBe("loudness#457cab")
})

test("a finding kept in the old flat shape reads as the one shape, and back", () => {
  const v1 = { check: "clips", level: "error", about: [{ name: "rider", key: "scene.tsx:12:5" }, { name: "seat" }], frames: [120, 140], says: "the rider is 4 cm into the seat", measure: { name: "depth", value: 0.04, unit: "m", limit: 0.005 }, fix: "raise the rider 4 cm", by: "raea render" }
  const f = readFinding(v1)!
  expect(f).toEqual(finding("clips", "error", "the rider is 4 cm into the seat", "raea render", { about: v1.about, frames: [120, 140] }, "raise the rider 4 cm", v1.measure))
  expect(f.id).toBe("clips#31e825")
  // written and read back, it is the same; nothing of the flat shape is left
  const v2 = JSON.parse(JSON.stringify(f))
  expect(v2.says).toBeUndefined()
  expect(readFinding(v2)).toEqual(f)
  // the older commands' words and what they're about, and a pass
  expect(readFinding({ check: "format", level: "warning", file: "chair.fbx", says: "raea loads glTF", fix: { run: "raea blender run convert.py" } }, "raea gen check")).toMatchObject({ source: "format", severity: "warn", where: { about: [{ name: "chair.fbx" }] }, fix: "raea blender run convert.py", evidence: { by: "raea gen check" } })
  expect(readFinding({ check: "expect.volume", level: "ok", says: "within" })).toBeNull()
  expect(readFinding({ frames: [1, 2] })).toBeNull()
})
