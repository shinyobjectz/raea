import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { MEDIA } from "../paths.ts"
import { rangeSource, withSequences } from "../sequences.ts"
import { frames, framesBytes, framesForget, framesHeld, framesKey } from "./frames.ts"

// A scene's drawn frames kept by range (raea docs/timeline.feature TL10f): what an edit draws again, what it
// leaves standing, and the store staying under its size.
const src = [
  'import { Composition, Sequence, registerRoot } from "raea"',
  'import { Camera3d, Mesh3d } from "raea/3d"',
  "function Shot() {",
  "  return (",
  "    <>",
  "      <Camera3d />",
  '      <Sequence from={0} durationInFrames={60} name="Approach">',
  "        <Mesh3d />",
  "      </Sequence>",
  '      <Sequence from={60} durationInFrames={30} name="Door">',
  "        <Mesh3d />",
  "      </Sequence>",
  "    </>",
  "  )",
  "}",
  'registerRoot(() => <Composition id="shot" width={1920} height={1080} fps={30} durationInFrames={90} component={Shot} />)',
  "",
].join("\n")

describe("what a range of a scene is drawn from", () => {
  it("is the same after an edit to a sequence that isn't on in it", () => {
    // the door (60 to 90) trimmed: the first two seconds are drawn from what they were
    const trimmed = withSequences(src, [{ op: "move", i: 3, from: 70, to: 90 }])
    expect(trimmed).not.toBe(src)
    expect(rangeSource(trimmed, [0, 60])).toBe(rangeSource(src, [0, 60]))
    expect(rangeSource(trimmed, [60, 90])).not.toBe(rangeSource(src, [60, 90]))
    // a change inside a sequence's own code, the same way
    const recoded = src.replace('name="Door">\n        <Mesh3d />', 'name="Door">\n        <Mesh3d scale={2} />')
    expect(rangeSource(recoded, [0, 60])).toBe(rangeSource(src, [0, 60]))
    expect(rangeSource(recoded, [60, 90])).not.toBe(rangeSource(src, [60, 90]))
  })

  it("is all of it after a change outside the sequences, or where a sequence's span is set in code", () => {
    const camera = src.replace("<Camera3d />", "<Camera3d fov={30} />")
    expect(rangeSource(camera, [0, 60])).not.toBe(rangeSource(src, [0, 60]))
    const coded = src.replace("from={60}", "from={START}")
    const codedDoor = coded.replace('name="Door">\n        <Mesh3d />', 'name="Door">\n        <Mesh3d scale={2} />')
    expect(rangeSource(codedDoor, [0, 60])).not.toBe(rangeSource(coded, [0, 60]))
  })
})

describe("the store of a scene's frames", () => {
  const store = path.join(MEDIA, `.test-scene-frames-${process.pid}`)
  let dir: string, file: string, log: string
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "scene-frames-"))
    file = path.join(dir, "shot.tsx")
    log = path.join(dir, "asked.log")
    writeFileSync(file, src)
    // raea, stood in: it writes the file it is asked for (2000 bytes) and notes the source it was given
    const bin = path.join(dir, "raea-stub")
    writeFileSync(bin, `#!/bin/sh\ncat "$2" | grep -o 'segments: [^ ]*' >> ${log}\nwhile [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then head -c 2000 /dev/zero > "$2"; fi; shift; done\n`)
    chmodSync(bin, 0o755)
    Object.assign(process.env, { RAEA_BIN: bin, RAEA_PROXY_STORE: store })
    mkdirSync(store, { recursive: true })
  })
  afterAll(() => {
    rmSync(store, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
    delete process.env.RAEA_BIN
    delete process.env.RAEA_PROXY_STORE
    delete process.env.RAEA_SCENE_FRAMES_LIMIT
  })
  const asked = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [])

  it("draws a range once, cut to it, and plays it from the store after", async () => {
    const first = await frames(file, [0, 60])
    expect(first).toMatchObject({ cached: false, window: [0, 60] })
    expect(first!.media).toMatch(/scene-frames\/[0-9a-f]{12}-[0-9a-f]{20}\.mp4$/)
    expect(asked()).toEqual(["segments: [[0,60]]"])
    expect(await frames(file, [0, 60])).toMatchObject({ cached: true, media: first!.media })
    expect(asked().length).toBe(1)
    // nothing is left beside the scene
    expect(readdirSync(dir).filter((f) => f.startsWith(".raea-frames"))).toEqual([])
  })

  it("after an edit, keeps the ranges the edit isn't on and draws the rest; an undo plays what it had", async () => {
    await frames(file, [60, 90])
    const was = framesHeld(file, [[0, 60], [60, 90]])
    expect(was.map((h) => h.window)).toEqual([[0, 60], [60, 90]])
    writeFileSync(file, withSequences(src, [{ op: "move", i: 3, from: 70, to: 90 }]))
    expect(framesHeld(file, [[0, 60], [60, 90]]).map((h) => h.window)).toEqual([[0, 60]])
    const n = asked().length
    expect(await frames(file, [60, 90])).toMatchObject({ cached: false })
    expect(asked().length).toBe(n + 1)
    // undone: the file as it was, its frames still there
    writeFileSync(file, src)
    expect(framesHeld(file, [[0, 60], [60, 90]])).toEqual(was)
    expect(framesKey(file, src, [60, 90])).not.toBe(framesKey(file, src, [0, 60]))
  })

  it("stays under its size: the ranges played longest ago go first", async () => {
    process.env.RAEA_SCENE_FRAMES_LIMIT = "5000"
    // three are kept so far (6000 bytes); a fourth is drawn, and the store is cut back to two
    await frames(file, [0, 30])
    const left = readdirSync(path.join(store, "scene-frames")).filter((f) => f.endsWith(".mp4"))
    expect(left.length).toBe(2)
    expect(framesHeld(file, [[0, 30]]).length).toBe(1)
  })

  it("says what a scene's ranges take, and forgets them when asked: another scene's stand", async () => {
    delete process.env.RAEA_SCENE_FRAMES_LIMIT
    const other = path.join(dir, "other.tsx")
    writeFileSync(other, src)
    await frames(other, [0, 30])
    await frames(file, [0, 30])
    await frames(file, [30, 60])
    const mine = framesBytes(file)
    expect(mine).toBeGreaterThanOrEqual(4000)
    expect(framesForget(file)).toEqual({ forgot: mine / 2000 })
    expect(framesBytes(file)).toBe(0)
    expect(framesHeld(file, [[0, 30]])).toEqual([])
    expect(framesHeld(other, [[0, 30]]).length).toBe(1)
  })
})
