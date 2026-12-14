// The rebuilt pack (B109): a decomposed piece measured on its render manifest, frame by frame, for pictures and clips
// from outside the kit's scenes, and for words in a stock face.
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { coverage, endCard, kitScenes, kitsIn, measure, rebuiltSource, sameCard, staging } from "../src/packs/rebuilt.ts"

const project = (kit: object | null) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "rebuilt-"))
  if (kit) {
    mkdirSync(path.join(root, "kits/game"), { recursive: true })
    writeFileSync(path.join(root, "kits/game/kit.json"), JSON.stringify(kit))
  }
  mkdirSync(path.join(root, "media"))
  writeFileSync(path.join(root, "media/store_1.png"), "")
  writeFileSync(path.join(root, "media/level.mp4"), "")
  writeFileSync(path.join(root, "media/level.render.json"), "{}")
  return root
}
const full = [0, 0, 1080, 1920]
const frames = (n: number, f: (i: number) => object) => ({ width: 1080, height: 1920, fps: 30, frames: Array.from({ length: n }, (_, i) => ({ frame: i, ...f(i) })) })

test("a project's kits are found, with how many scenes each carries", () => {
  const root = project({ schema: 1, game: { name: "g" }, entities: [] })
  expect(kitsIn(root)).toEqual([{ dir: "kits/game", scenes: [], schema: 1 }])
  expect(kitsIn(project(null))).toEqual([])
})

test("a cut of store screenshots under captions is drawn from outside; one staged from the kit is not", () => {
  const root = project({ schema: 2, game: { name: "g" }, scenes: [{ id: "level" }] })
  const shots = measure(frames(90, () => ({ pictures: [{ kind: "img", box: full, opacity: 1 }], text: [{ text: "Plant now", caption: true }] })) as never, root)
  expect(shots.captured).toBe(90)
  expect(shots.stock).toBe(0)
  // the 3D canvas draws the kit's scenes: the manifest shows no pictures under the words
  const staged = measure(frames(90, () => ({ pictures: [{ kind: "fill", box: [0, 1600, 1080, 320] }], text: [{ text: "Plant now", family: "Lilita One" }] })) as never, root)
  expect(staged.captured).toBe(0)
  expect(staged.stock).toBe(0)
})

test("a clip raea rendered from a scene, or a kit's scene file, is the game rebuilt; a store picture is not", () => {
  const root = project(null)
  expect(rebuiltSource("media/level.mp4", root)).toBe(true)
  expect(rebuiltSource("kits/game/scenes/level_1.glb", root)).toBe(true)
  expect(rebuiltSource("store_1.png", root)).toBe(false)
  expect(rebuiltSource(undefined, root)).toBe(false)
})

test("a phone-sized screenshot in a corner is a beat, not the frame; words in no face of their own are stock", () => {
  const root = project(null)
  const m = measure(frames(30, () => ({ videos: [{ src: "capture.mp4", box: [540, 960, 540, 960], opacity: 1 }], text: [{ text: "Download now" }, { text: "word", caption: true }] })) as never, root)
  expect(m.captured).toBe(0)
  expect(m.stock).toBe(30)
  expect(m.faces).toEqual(["the renderer's default face"])
  expect(coverage([[0, 0, 540, 1920], [0, 0, 540, 1920]], 1080, 1920)).toBeCloseTo(0.5)
})

test("the game staged, not stood still: a cut whose kit scenes never move or play a clip, and words claiming what nothing shows (B140)", () => {
  const scenes = [
    { id: "level_1", name: "Level 1", role: "level", model: "scenes/level_1.glb" },
    { id: "boss", name: "Boss", role: "character", model: "scenes/boss.glb", animations: ["Idle", "Die"] },
    { id: "burst", name: "Burst", role: "effect", model: "scenes/burst.glb" },
  ]
  const kit = kitScenes(project({ schema: 3, game: { name: "g" }, entities: [], scenes }))
  expect([...kit.keys()].sort()).toEqual(["boss.glb", "burst.glb", "level_1.glb"])
  const still = { src: "media/level_1.glb", first: 0, last: 59, moved: false, clips: [], active: [] }
  const boss = (o: object) => ({ src: "media/boss.glb", first: 0, last: 59, moved: false, clips: [], active: [], ...o })
  const words = frames(60, (i) => (i >= 40 ? { text: [{ text: "BOSS CRUSHED", opacity: 1 }] } : {}))
  // a round's cut: the camera flies over a level and a boss that never move, and the words say the boss was crushed
  const diorama = staging({ ...words, models: [still, boss({})] }, kit)
  expect(diorama).toEqual({ shown: ["Level 1", "Boss"], still: true, claims: ["BOSS CRUSHED"], merges: [], merger: false })
  // the boss plays its death clip under the words: staged, the claim shown
  expect(staging({ ...words, models: [still, boss({ clips: ["Die"], active: [[38, 59]] })] }, kit)).toEqual({ shown: ["Level 1", "Boss"], still: false, claims: [], merges: [], merger: false })
  // the boss walks early and the words come later with nothing happening then: staged, the claim not shown; a burst
  // over the words shows it
  const early = boss({ moved: true, active: [[0, 20]] })
  expect(staging({ ...words, models: [still, early] }, kit).claims).toEqual(["BOSS CRUSHED"])
  expect(staging({ ...words, models: [still, early, { src: "media/burst.glb", first: 40, last: 50, moved: false, clips: [], active: [] }] }, kit).claims).toEqual([])
  // a walk, or a burst running from the start, isn't the claim shown (B144); with no effects in the kit, the walk is
  const walks = boss({ moved: true, clips: ["Move"], active: [[0, 59]] })
  expect(staging({ ...words, models: [still, walks, { src: "media/burst.glb", first: 0, last: 59, moved: false, clips: [], active: [] }] }, kit).claims).toEqual(["BOSS CRUSHED"])
  expect(staging({ ...words, models: [still, walks] }, kitScenes(project({ schema: 3, game: { name: "g" }, entities: [], scenes: scenes.slice(0, 2) }))).claims).toEqual([])
  expect(staging({ ...words, models: [still], frames: words.frames.map((f) => ({ ...f, text: [{ text: "WAVE 10 CLEARED!" }] })) }, kit).claims).toEqual(["WAVE 10 CLEARED!"])
  // no kit scene on screen, or a render from before the manifest said its models: nothing to hold
  expect(staging({ ...words, models: [] }, kit)).toEqual({ shown: [], still: false, claims: [], merges: [], merger: false })
  expect(staging(words, kit).still).toBe(false)
})

test("a merge, a tier or an upgrade claimed is shown by the kit's merge alone: its clip or its effect, never another (B158)", () => {
  const scenes = [
    { id: "farm", name: "Farm", role: "level", model: "scenes/farm.glb" },
    { id: "veggie", name: "Veggie", role: "character", model: "scenes/veggie.glb", animations: ["Idle", "Hop", "Merge"] },
    { id: "burst", name: "Burst", role: "effect", model: "scenes/burst.glb" },
    { id: "merge_pop", name: "Merge Pop", role: "effect", model: "scenes/merge_pop.glb" },
  ]
  const kit = kitScenes(project({ schema: 3, game: { name: "g" }, entities: [], scenes }))
  const farm = { src: "media/farm.glb", first: 0, last: 59, moved: true, clips: [], active: [[0, 59]] }
  const unit = (o: object) => ({ src: "media/veggie.glb", first: 0, last: 59, moved: false, clips: [], active: [], ...o })
  const words = frames(60, (i) => (i >= 40 ? { text: [{ text: "TIER 2 VEGGIE" }] } : {}))
  // a round's cut: the words over one unit standing alone, a burst (not the merge) coming in with them
  const alone = staging({ ...words, models: [farm, unit({}), { src: "media/burst.glb", first: 40, last: 50, moved: false, clips: [], active: [] }] }, kit)
  expect(alone.merges).toEqual(["TIER 2 VEGGIE"])
  expect(alone.claims).toEqual([])
  expect(alone.merger).toBe(true)
  // a unit hopping isn't a merge; its merge clip under the words, or the merge effect coming in with them, is
  expect(staging({ ...words, models: [farm, unit({ moved: true, clips: ["Hop"], active: [[30, 59]] })] }, kit).merges).toEqual(["TIER 2 VEGGIE"])
  expect(staging({ ...words, models: [farm, unit({ clips: ["Merge"], active: [[36, 50]] })] }, kit).merges).toEqual([])
  expect(staging({ ...words, models: [farm, unit({}), { src: "media/merge_pop.glb", first: 38, last: 50, moved: false, clips: [], active: [] }] }, kit).merges).toEqual([])
  // a kit with no merge in it: no clip or effect can show the words
  const bare = staging({ ...words, models: [farm, unit({ moved: true, clips: ["Hop"], active: [[30, 59]] })] }, kitScenes(project({ schema: 3, game: { name: "g" }, entities: [], scenes: [scenes[0], { ...scenes[1], animations: ["Idle", "Hop"] }, scenes[2]] })))
  expect(bare).toMatchObject({ merges: ["TIER 2 VEGGIE"], merger: false })
  expect(staging({ ...words, models: [farm, unit({})], frames: words.frames.map((f) => ({ ...f, text: [{ text: "MERGE TO UPGRADE!" }] })) }, kit).merges).toEqual(["MERGE TO UPGRADE!"])
})

test("each ad its own end card: a cut ending on the same card as another ad of the set is found; its own other sizes aren't (B158)", () => {
  const root = project(null)
  const dir = path.join(root, "out/cuts")
  mkdirSync(dir, { recursive: true })
  const card = (cta: string, logo = "logo.png") => frames(90, (i) => (i >= 60 ? { pictures: [{ kind: "img", src: `media/${logo}`, box: full }], text: [{ text: cta }, { text: "play", caption: true }] } : { text: [{ text: `beat ${i}` }] }))
  const cut = (name: string, m: object) => {
    writeFileSync(path.join(dir, `${name}.mp4`), "")
    writeFileSync(path.join(dir, `${name}.render.json`), JSON.stringify(m))
  }
  const same = card("Download now  FREE")
  cut("game_mechanic_a_v1_9x16", same)
  cut("game_mechanic_a_v1_16x9", same)
  cut("game_nearmiss_a_v1_9x16", card("download now free"))
  cut("game_progression_a_v1_9x16", card("Grow your farm to tier 10", "farm_logo.png"))
  const c = endCard(same as never)!
  expect(c).toContain("w:download now free")
  expect(c).not.toContain("play")
  expect(sameCard(path.join(dir, "game_mechanic_a_v1_9x16.mp4"), c)).toEqual(["game_nearmiss_a_v1_9x16.mp4"])
  expect(sameCard(path.join(dir, "game_progression_a_v1_9x16.mp4"), endCard(card("Grow your farm to tier 10", "farm_logo.png") as never)!)).toEqual([])
  // nothing to read in the last second: no card
  expect(endCard(frames(30, () => ({ pictures: [{ kind: "img", src: "a.png", box: full }] })) as never)).toBeNull()
})
