// Footage into a project by path (footage.ts): the dry run's clone-or-copy verdict and what it costs, the clips cloned
// into assets/footage/ with their names kept, and a copy that would leave the Mac under its reserve refused.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { addFootage, footage, planFootage, reserveFor } from "./footage.ts"

let dir: string
let project: string
let cards: string
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-footage-"))
  project = path.join(dir, "studio", "film")
  cards = path.join(dir, "card")
  mkdirSync(project, { recursive: true })
  mkdirSync(path.join(cards, "CLIP"), { recursive: true })
  writeFileSync(path.join(cards, "A001.mov"), Buffer.alloc(3000, 1))
  writeFileSync(path.join(cards, "CLIP", "A002.mov"), Buffer.alloc(2000, 2))
  writeFileSync(path.join(cards, "CLIP", "A001.mov"), Buffer.alloc(1000, 3))
  writeFileSync(path.join(cards, "MEDIAPRO.XML"), "<xml/>")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const GB = 1024 ** 3
const roomy = { disk: () => ({ bavail: 500 * GB, bsize: 1, blocks: 1000 * GB }) }

test.skipIf(process.platform !== "darwin")("on the same disk each clip is a clone: no space, names kept, a second of a name beside it", async () => {
  const p = await planFootage(project, [cards], roomy)
  expect(p.clips.map((c) => [path.relative(cards, c.from), c.to, c.clone])).toEqual([
    ["A001.mov", "assets/footage/A001.mov", true],
    ["CLIP/A001.mov", "assets/footage/A001-2.mov", true],
    ["CLIP/A002.mov", "assets/footage/A002.mov", true],
  ])
  expect(p).toMatchObject({ bytes: 6000, costs: 0 })
  expect(p.refused).toBeUndefined()
  const r = await addFootage(project, [cards], roomy)
  expect(r.added).toHaveLength(3)
  expect(readFileSync(path.join(project, "assets/footage/A001-2.mov")).equals(Buffer.alloc(1000, 3))).toBe(true)
  // the clips where they were are untouched
  expect(statSync(path.join(cards, "A001.mov")).size).toBe(3000)
  // a file of the project's own isn't added again
  expect((await planFootage(project, [path.join(project, "assets/footage/A001.mov")], roomy)).skipped).toEqual([{ from: path.join(project, "assets/footage/A001.mov"), why: "is in the project already" }])
})

test("from another disk it's a copy, said with its size, and refused when it would leave the Mac under its reserve", async () => {
  const otherDisk = { devOf: (p: string) => (p.startsWith(cards) ? 2 : 1) }
  const p = await planFootage(project, [path.join(cards, "A001.mov")], { ...roomy, ...otherDisk })
  expect(p.clips[0]).toMatchObject({ clone: false, bytes: 3000 })
  expect(p).toMatchObject({ costs: 3000 })
  expect(p.refused).toBeUndefined()
  // free space just over the reserve: the copy would take it under
  const tight = { disk: () => ({ bavail: reserveFor(1000 * GB) + 2000, bsize: 1, blocks: 1000 * GB }), ...otherDisk }
  const q = await planFootage(project, [path.join(cards, "A001.mov")], tight)
  expect(q.refused).toMatch(/Link the folder as a library instead/)
  await expect(addFootage(project, [path.join(cards, "A001.mov")], tight)).rejects.toThrow(/under/)
})

test("names differing only in case are two names to plan, as a Mac's disk holds one of them: the second gets -2 and both land", async () => {
  mkdirSync(path.join(cards, "CLIP2"))
  writeFileSync(path.join(cards, "B001.MOV"), Buffer.alloc(100, 4))
  writeFileSync(path.join(cards, "CLIP2", "b001.mov"), Buffer.alloc(200, 5))
  const p = await planFootage(project, [path.join(cards, "B001.MOV"), path.join(cards, "CLIP2", "b001.mov")], roomy)
  expect(p.clips.map((c) => c.to)).toEqual(["assets/footage/B001.MOV", "assets/footage/b001-2.mov"])
  const r = await addFootage(project, [path.join(cards, "B001.MOV"), path.join(cards, "CLIP2", "b001.mov")], roomy)
  expect(r.added).toHaveLength(2)
  expect(statSync(path.join(project, "assets/footage/b001-2.mov")).size).toBe(200)
  expect(statSync(path.join(project, "assets/footage/B001.MOV")).size).toBe(100)
})

test("a copy that stops partway leaves no clip that looks whole: it's written under a hidden .part name and renamed when done", async () => {
  const half = async (from: string, to: string) => {
    writeFileSync(to, readFileSync(from).subarray(0, 1000))
    throw new Error("the drive went away")
  }
  await expect(addFootage(project, [path.join(cards, "A001.mov")], { ...roomy, clone: half })).rejects.toThrow("the drive went away")
  expect(readdirSync(path.join(project, "assets/footage"))).toEqual([])
  // and a whole one lands under its own name, with nothing left beside it
  const seen: string[] = []
  await addFootage(project, [path.join(cards, "A001.mov")], { ...roomy, clone: async (from, to) => (seen.push(path.basename(to)), writeFileSync(to, readFileSync(from))) })
  expect(seen).toEqual([".A001.mov.part"])
  expect(readdirSync(path.join(project, "assets/footage"))).toEqual(["A001.mov"])
})

test("the host op: paths by the chooser (a test's own list) or an agent's, and nothing for a file that isn't footage", async () => {
  process.env.RAEA_FOOTAGE_PICK = `${path.join(cards, "A001.mov")}\n${path.join(cards, "MEDIAPRO.XML")}`
  try {
    const p = (await footage({ op: "footage", workspace: "w", project: "film" }, async () => project)) as Awaited<ReturnType<typeof planFootage>>
    expect(p.clips.map((c) => c.to)).toEqual(["assets/footage/A001.mov"])
    expect(p.skipped).toEqual([{ from: path.join(cards, "MEDIAPRO.XML"), why: "isn't a file a project uses: footage, a sound, a still, a model, a font or a document" }])
  } finally {
    delete process.env.RAEA_FOOTAGE_PICK
  }
  await expect(footage({ op: "footage", workspace: "w", project: "gone" }, async () => null)).rejects.toThrow("isn't on this Mac")
})

test("a model, a font or a document goes into assets/ itself, footage into assets/footage/, each folder naming its own", async () => {
  const kit = path.join(dir, "kit")
  mkdirSync(kit)
  writeFileSync(path.join(kit, "chair.glb"), Buffer.alloc(500, 4))
  writeFileSync(path.join(kit, "Geist.ttf"), Buffer.alloc(200, 5))
  writeFileSync(path.join(kit, "A001.mov"), Buffer.alloc(100, 6))
  mkdirSync(path.join(project, "assets"), { recursive: true })
  writeFileSync(path.join(project, "assets", "chair.glb"), "already")
  const p = await planFootage(project, [kit], roomy)
  expect(p.clips.map((c) => c.to).sort()).toEqual(["assets/Geist.ttf", "assets/chair-2.glb", "assets/footage/A001.mov"])
  await addFootage(project, [kit], roomy)
  expect(readFileSync(path.join(project, "assets/chair-2.glb")).equals(Buffer.alloc(500, 4))).toBe(true)
  expect(readFileSync(path.join(project, "assets/chair.glb"), "utf8")).toBe("already")
  expect(statSync(path.join(project, "assets/footage/A001.mov")).size).toBe(100)
})
