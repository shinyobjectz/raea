import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { blendOf, openIn, projectOf, why } from "./engines"

// what raea blender open and raea godot export print (11-11), trimmed
const BLENDER = `scene export: 4 parts, the camera and the ambient in /p/out/blender/edit (frames 0-0)
built in Blender: /p/out/blender/edit/edit.blend; after changing it there, save and run: raea blender back /p/out/blender/edit/edit.blend`
const GODOT = `a Godot project in /p/out/godot/edit: main.tscn with 4 nodes, a camera and 1 animated track; 1 instanced part left
run it: raea godot run SCRIPT.ts --project /p/out/godot/edit (or --movie); edit it: raea godot open /p/out/godot/edit; then raea godot back /p/out/godot/edit`

describe("Blender and Godot from the app", () => {
  it("reads where raea built the scene", () => {
    expect(blendOf(BLENDER)).toBe("/p/out/blender/edit/edit.blend")
    expect(projectOf(GODOT)).toBe("/p/out/godot/edit")
    expect(blendOf(GODOT)).toBeNull()
    expect(projectOf(BLENDER)).toBeNull()
  })

  it("says why not in a line, and what to do when the program isn't set up", () => {
    expect(why("REFUSED  edit.tsx has no 3D: nothing to export")).toBe("edit.tsx has no 3D: nothing to export")
    expect(why("error: no Blender: raea setup blender finds or downloads one")).toMatch(/^Blender isn't set up/)
    expect(why("no Godot with GodotJS: raea setup godot downloads it")).toMatch(/^Godot isn't set up/)
  })

  it("opens the item's own composition, from its folder, and refuses anything else", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "engines-"))
    const tsx = path.join(dir, "edit.tsx")
    writeFileSync(tsx, "export {}")
    const calls: [string[], string][] = []
    const exec = async (args: string[], cwd: string) => (calls.push([args, cwd]), args[0] === "blender" ? BLENDER : args[1] === "export" ? GODOT : "")
    expect(await openIn("blender", tsx, exec)).toEqual({ app: "blender", file: "/p/out/blender/edit/edit.blend", back: "raea blender back /p/out/blender/edit/edit.blend" })
    expect(await openIn("godot", tsx, exec)).toEqual({ app: "godot", file: "/p/out/godot/edit", back: "raea godot back /p/out/godot/edit" })
    expect(calls).toEqual([
      [["blender", "open", tsx], dir],
      [["godot", "export", tsx], dir],
      [["godot", "open", "/p/out/godot/edit"], dir],
    ])
    await expect(openIn("maya", tsx, exec)).rejects.toThrow(/Blender or Godot, not maya/)
    await expect(openIn("blender", path.join(dir, "clip.mp4"), exec)).rejects.toThrow(/no .tsx behind it/)
    await expect(openIn("godot", path.join(dir, "gone.tsx"), exec)).rejects.toThrow(/isn't on this computer/)
  })
})
