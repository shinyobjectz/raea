import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { askScene } from "./routes.ts"

// The timeline under a scene (raea docs/timeline.feature TL14c): its sequences as tracks, an edit written into the
// scene's own file, and Undo taking it back.
const src = [
  'import { Composition, Sequence, registerRoot } from "raea"',
  'import { Camera3d, Mesh3d } from "raea/3d"',
  "function Shot() {",
  "  return (",
  "    <>",
  "      <Camera3d />",
  "      <Sequence from={0} durationInFrames={60} name=\"Approach\">",
  "        <Mesh3d />",
  "      </Sequence>",
  "      <Sequence from={60} durationInFrames={30} name=\"Door\">",
  "        <Mesh3d />",
  "      </Sequence>",
  "    </>",
  "  )",
  "}",
  'registerRoot(() => <Composition id="shot" width={1920} height={1080} fps={30} durationInFrames={90} component={Shot} />)',
  "",
].join("\n")

type Laid = { parts: { i: number; label: string; from: number; to: number }[]; fps: number; total: number; undoable: boolean }

describe("a scene's sequences are its timeline's tracks", () => {
  it("lists them, writes a move and a split into the scene's file, and Undo takes each back", async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), "scene-tracks-")), "shot.tsx")
    writeFileSync(file, src)
    const read = (await askScene({ op: "tracks", file })) as Laid
    expect(read.parts.map((p) => `${p.label} ${p.from}-${p.to}`)).toEqual(["Approach 0-60", "Door 60-90"])
    expect([read.fps, read.total, read.undoable]).toEqual([30, 90, false])
    const door = read.parts[1].i
    const moved = (await askScene({ op: "sequences", file, ops: [{ op: "move", i: door, from: 50, to: 80 }] })) as Laid
    expect(moved.parts.map((p) => `${p.from}-${p.to}`)).toEqual(["0-60", "50-80"])
    expect(readFileSync(file, "utf8")).toContain('<Sequence from={50} durationInFrames={30} name="Door">')
    expect(moved.undoable).toBe(true)
    const split = (await askScene({ op: "sequences", file, ops: [{ op: "split", i: read.parts[0].i, at: 20 }] })) as Laid
    expect(split.parts.length).toBe(3)
    // Undo steps back through the file's own history, the inspector's too
    expect(((await askScene({ op: "untrack", file })) as Laid).parts.length).toBe(2)
    expect(((await askScene({ op: "untrack", file })) as Laid).parts.map((p) => `${p.from}-${p.to}`)).toEqual(["0-60", "60-90"])
    expect(readFileSync(file, "utf8")).toBe(src)
  })

  it("takes a scene's timing only: a key or a transition there is refused, and the file is left alone", async () => {
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), "scene-tracks-")), "shot.tsx")
    writeFileSync(file, src)
    const i = ((await askScene({ op: "tracks", file })) as Laid).parts[0].i
    await expect(askScene({ op: "sequences", file, ops: [{ op: "keys", i, keys: { scale: [[0, 1]] } }] })).rejects.toThrow("take a move, a trim, a split or a delete")
    expect(readFileSync(file, "utf8")).toBe(src)
  })
})
