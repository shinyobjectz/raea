// A cut checked on its plan before it's drawn (src/plan.ts): what its frames show read from its sources' frames, what it
// says from its takes' words, and the floor's text rules on every frame
import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { type Answer, useSender } from "../src/media.ts"
import { compose, drawn, layersOf, linesOf, PLAN_SOFT, said, samples, textRules, textRuns } from "../src/plan.ts"
import { goalCheck, text, writeReport } from "../src/run.ts"
import { CLIP, project, put } from "./project.ts"

const full = (over: Record<string, unknown> = {}) => ({ src: "a.mp4", at: 1, box: [0, 0, 1080, 1920], fit: "cover", ...over })

test("a video is drawn by its fit and object-position, and what of it the frame shows is its crop", () => {
  // a 16:9 picture covering a 9:16 frame, centred: 3413 px wide, 1167 px of it off each side
  const c = drawn(full(), 1920, 1080)
  expect(c.map(Math.round)).toEqual([-1167, 0, 3413, 1920])
  // object-position 76% across (as `position: [0, 0.76, 0, 0.5]` says it)
  expect(Math.round(drawn(full({ position: [0, 0.76, 0, 0.5] }), 1920, 1080)[0])).toBe(Math.round(0.76 * (1080 - 3413.33)))
  // contain letterboxes it; fill stretches it
  expect(drawn(full({ fit: "contain" }), 1920, 1080).map(Math.round)).toEqual([0, 656, 1080, 608])
  expect(drawn(full({ fit: "fill" }), 1920, 1080)).toEqual([0, 0, 1080, 1920])
  const [l] = layersOf([full() as never], 1080, 1920, () => [1920, 1080])
  expect(l.crop).toEqual([0.342, 0, 0.316, 1])
  // a box clipped by its parent (`clip`) shows only that part of it
  const [h] = layersOf([full({ box: [-566, 0, 4096, 2304], clip: [0, 0, 1080, 1920] }) as never], 1080, 1920, () => [3840, 2160])
  expect(h.seen).toEqual([0, 0, 1080, 1920])
  expect(h.crop[3]).toBeCloseTo(1920 / 2304, 3)
  // a fading video is left out while another shows; alone it's what's seen
  expect(layersOf([full() as never, full({ opacity: 0.2 }) as never], 1080, 1920, () => [1920, 1080])).toHaveLength(1)
})

test("a source's scene, read of its crop, lands in the cut's frame: a face at the crop's edge is a face at the frame's", () => {
  // the reader read the crop (304x540 of a 960x540 picture) at 540 wide: a face touching its right edge, a person
  const scene = { w: 540, h: 960, grid: { cols: 27, rows: 48, people: Array.from({ length: 48 }, (_, r) => (r > 20 ? "7".repeat(27) : "0".repeat(27))) }, things: [[100, 300, 300, 660, "person", 0.9]], faces: [[480, 200, 60, 80, "face", 0.9]] }
  const faces = { w: 540, h: 960, faces: [[480, 200, 60, 80, 0.9]] }
  const ls = layersOf([full() as never], 1080, 1920, () => [960, 540])
  const out = compose(ls, 1080, 1920, () => ({ scene, faces }) as never)
  expect(out.scene?.w).toBe(540)
  const [x, y, w, h] = out.faces!.faces[0]
  expect(Math.round(x + w)).toBe(540)
  expect([Math.round(y), Math.round(h)]).toEqual([200, 80])
  expect(out.scene!.grid.people[30]).toBe("7".repeat(27))
  expect(out.scene!.things[0][4]).toBe("person")
  // a video drawn over the bottom half hides what's under it there, and its top edge is a seam
  const two = layersOf([full() as never, full({ box: [0, 960, 1080, 960] }) as never], 1080, 1920, () => [960, 540])
  const low = { ...scene, things: [[100, 600, 300, 300, "dog", 0.9]] }
  const o2 = compose(two, 1080, 1920, (l) => (l.v.box[1] ? ({ scene: { ...scene, things: [], faces: [] }, faces: { ...faces, faces: [] } } as never) : ({ scene: low, faces } as never)))
  expect(o2.faces!.seams).toContainEqual(["h", 480, 1])
  expect(o2.scene!.things).toEqual([])
})

test("what a plan's cut says is its voice clips' takes' words, where the clips put them", () => {
  const take = [{ text: "one", start: 10, end: 10.4 }, { text: "two", start: 10.5, end: 10.9 }, { text: "three", start: 11, end: 11.5 }, { text: "four", start: 11.6, end: 12 }]
  // frames 30-75 at 30 fps (1.0-2.5 s) show the take from 10.45 s: "one" is out, "three" whole, "four" cut a little
  const w = said([{ from: 30, to: 75, src: "media/take.mp4", at: 10.45 }], 30, () => take)
  expect(w.map((x) => x.text)).toEqual(["two", "three", "four"])
  expect(w[0].start).toBeCloseTo(1.05, 5)
  // music isn't speech
  expect(said([{ from: 0, to: 30, src: "music/bed.mp3", at: 0 }], 30, () => take)).toEqual([])
})

test("the floor's text rules hold every frame of a plan: the UI zones, the frame's edges", () => {
  const frames = Array.from({ length: 60 }, (_, f) => ({ frame: f, text: [
    { text: "In the zone at the right", box: [100, 830, 900, 93], ink: [139, 830, 860, 93], size: 58 },
    { text: "Clear of everything", box: [200, 1000, 680, 93], size: 58 },
    { text: "Off the frame entirely here", box: [900, 1200, 600, 93], ink: [900, 1200, 600, 93], size: 58 },
  ] }))
  const m = { width: 1080, height: 1920, fps: 30, length: 60, frames }
  const r = textRules(m)
  expect(r.map((x) => [x.rule, x.level])).toEqual([["safe-area", "error"], ["clipped", "error"]])
  expect(r[0].says).toMatch(/sits in the app's UI zone at the right \(keep 140 px clear\)/)
  // a typed text (growing into the next) is one run, judged by its last text
  const typed = textRuns({ fps: 30, frames: ["Hel", "Hello", "Hello there"].map((t, f) => ({ frame: f, text: [{ text: t, box: [300, 900, 400, 80], size: 60 }] })) })
  expect(typed.map((x) => x.text)).toEqual(["Hello there"])
  expect(samples(m)).toEqual([0, 0.5, 1, 1.5])
  // a text laid out on several lines is read a line each, as the export's reader reads it
  expect(linesOf("Make your Wishlist and organize your Gift Exchange", [0, 100, 600, 200], 2).map((l) => l[4])).toEqual(["Make your Wishlist and", "organize your Gift Exchange"])
})

test("raea goal check --at edit --manifest PLAN EDIT.tsx: the cut's plan is checked, named for its export, before it's drawn", async () => {
  const d = project(null)
  put(d, "edit.tsx", "export default 1\n")
  put(d, "media/take.mp4", readFileSync(CLIP))
  const frames = Array.from({ length: 90 }, (_, f) => ({ frame: f, videos: [{ src: "media/take.mp4", at: f / 30, box: [0, 0, 1080, 1920], fit: "cover", opacity: 1 }], text: [{ text: "Down in the bottom zone", box: [140, 1600, 800, 90], size: 60 }] }))
  const plan = put(d, "out/cuts/ad_concept_v1_9x16.plan.json", JSON.stringify({ width: 1080, height: 1920, fps: 30, length: 90, plan: true, frames, sounds: { fps: 30, clips: [] } }))
  // the farm's reader, standing in: every crop read has a face cut by its right edge
  const before = process.env.RAEA_CLOUD_GPU_URL
  process.env.RAEA_CLOUD_GPU_URL = "http://farm.test"
  let read = 0
  useSender(async (_url, body): Promise<Answer> => {
    const n = (JSON.parse(String(body)) as { frames: string[] }).frames.length
    read += n
    const g = { w: 540, h: 960, grid: { cols: 27, rows: 48, people: Array(48).fill("0".repeat(27)) }, things: [], faces: [[470, 300, 70, 120, "face", 0.9]], seams: [] }
    return { status: 200, ok: true, text: JSON.stringify({ frames: Array(n).fill(g) }) }
  })
  try {
    const r = await goalCheck({ cwd: d, files: [path.join(d, "edit.tsx")], at: "edit", manifest: plan })
    const mine = r.findings.filter((x) => x.file === "out/cuts/ad_concept_v1_9x16.mp4")
    expect(mine.some((x) => x.check === "floor" && x.level === "error" && /UI zone at the bottom/.test(x.says))).toBe(true)
    // a face cut by the edge is read from the source frames: on a plan it's told, and the render's check holds it
    expect(mine.some((x) => x.check === "frames" && x.level === "warn" && /right edge/.test(x.says) && x.says.endsWith(PLAN_SOFT))).toBe(true)
    // only what the plan knows exactly holds it: floor, sound and text sizes
    expect(mine.filter((x) => x.level === "error").every((x) => x.check === "floor" || x.check === "sound" || (x.check === "frames" && /px/.test(x.says)))).toBe(true)
    expect(r.passed).toBe(false)
    expect(read).toBe(6)
    // each source frame's reading is kept: the plan checked again reads nothing
    await goalCheck({ cwd: d, files: [path.join(d, "edit.tsx")], at: "edit", manifest: plan })
    expect(read).toBe(6)
    writeReport(r, [], plan)
    expect(existsSync(path.join(d, "out/cuts/ad_concept_v1_9x16.plan.check.json"))).toBe(true)
  } finally {
    if (before === undefined) delete process.env.RAEA_CLOUD_GPU_URL
    else process.env.RAEA_CLOUD_GPU_URL = before
  }
})

/** a plan of one cut with nothing in it to fix: its text inside the safe area, over the test clip */
function cleanPlan(d: string, name = "out/cuts/ad_concept_v1_9x16.plan.json") {
  put(d, "edit.tsx", "export default 1\n")
  put(d, "media/take.mp4", readFileSync(CLIP))
  const frames = Array.from({ length: 60 }, (_, f) => ({ frame: f, videos: [{ src: "media/take.mp4", at: f / 30, box: [0, 0, 1080, 1920], fit: "cover", opacity: 1 }], text: [{ text: "Safe in the middle", box: [140, 900, 800, 90], size: 60 }] }))
  return put(d, name, JSON.stringify({ width: 1080, height: 1920, fps: 30, length: 60, plan: true, frames, sounds: { fps: 30, clips: [] } }))
}
/** the farm's reader, standing in for a test: `answer` gives each POST's reply */
async function withFarm<T>(answer: (n: number) => Answer, run: () => Promise<T>): Promise<T> {
  const before = process.env.RAEA_CLOUD_GPU_URL
  process.env.RAEA_CLOUD_GPU_URL = "http://farm.test"
  useSender(async (_url, body) => answer((JSON.parse(String(body)) as { frames: string[] }).frames.length))
  try {
    return await run()
  } finally {
    if (before === undefined) delete process.env.RAEA_CLOUD_GPU_URL
    else process.env.RAEA_CLOUD_GPU_URL = before
  }
}
const EMPTY = { w: 540, h: 960, grid: { cols: 27, rows: 48, people: Array(48).fill("0".repeat(27)) }, things: [], faces: [], seams: [] }

test("a plan holds its own cut alone: the brief's count, its quotes and the project's checks don't stop it being drawn", async () => {
  // the brief asks for 10 cuts, 1 is planned, and the open item about the count waits for a person (who answers at the
  // first stop, after the first render); the brief's text isn't in the project either
  const asked = { question: "Only 2 interviews came: cut fewer?", from: "10 total videos", about: "count" }
  const d = project({ kind: "cut", packs: { naming: false }, cut: { brief: "media/brief.txt", count: { value: 10, from: "10 total videos" }, formats: ["9:16"], cuts: [{ id: "ad_concept_v1" }], open: [asked] } })
  const plan = cleanPlan(d)
  const r = await withFarm(
    (n) => ({ status: 200, ok: true, text: JSON.stringify({ frames: Array(n).fill(EMPTY) }) }),
    () => goalCheck({ cwd: d, files: [path.join(d, "edit.tsx")], at: "edit", manifest: plan }),
  )
  expect(r.findings.filter((x) => x.level === "error")).toEqual([])
  expect(r.checks).not.toContain("count")
  expect(r.checks).not.toContain("quotes")
  expect(r.checks).not.toContain("registered")
  expect(r.passed).toBe(true)
  // the same project checked at edit without a plan still holds the count
  const whole = await goalCheck({ cwd: d, at: "edit" })
  expect(whole.findings.some((x) => x.check === "count" && x.level === "error")).toBe(true)
})

test("a plan the farm can't read waits: nothing to fix, so it doesn't fail", async () => {
  const d = project(null)
  const plan = cleanPlan(d)
  let asked = 0
  const r = await withFarm(
    () => {
      asked++
      return { status: 503, ok: false, text: "busy" }
    },
    () => goalCheck({ cwd: d, files: [path.join(d, "edit.tsx")], at: "edit", manifest: plan }),
  )
  expect(asked).toBeGreaterThan(0)
  expect(r.broke).toEqual([])
  expect(r.waits.map((w) => w.check)).toContain("frames")
  expect(r.waits.find((w) => w.check === "frames")?.says).toMatch(/render's check holds it.*503/)
  expect(r.errors).toBe(0)
  expect(r.passed).toBe(true)
  expect(text(r)).toMatch(/^PASSED .*waiting/m)
})

test("on a plan, text over a face and talking with no captions are warnings: the render's check holds them", async () => {
  const d = project({ kind: "cut", packs: { naming: false }, cut: { formats: ["9:16"], cuts: [{ id: "ad_concept_v1" }] } })
  // a caption with nothing said under it, straight over a face the farm reads in every frame
  const plan = cleanPlan(d)
  const m = JSON.parse(readFileSync(plan, "utf8"))
  m.length = 240
  m.frames = Array.from({ length: 240 }, (_, f) => ({ frame: f, videos: [{ src: "media/take.mp4", at: (f % 90) / 30, box: [0, 0, 1080, 1920], fit: "cover", opacity: 1 }], text: f < 60 ? [{ text: "Nobody says this at all", box: [140, 300, 800, 300], size: 60 }] : [] }))
  // ... and from 5 s, past a text hook's opening, the take talks with no caption up
  put(d, "media/take.words.json", JSON.stringify("so this is what we said".split(" ").map((t, i) => ({ text: t, start: 0.3 + i * 0.4, end: 0.6 + i * 0.4 }))))
  m.sounds.clips = [{ key: "v", from: 150, to: 240, src: "media/take.mp4", at: 0 }]
  put(d, "out/cuts/ad_concept_v1_9x16.plan.json", JSON.stringify(m))
  const face = { ...EMPTY, faces: [[170, 150, 200, 200, "face", 0.95]] }
  const r = await withFarm(
    (n) => ({ status: 200, ok: true, text: JSON.stringify({ frames: Array(n).fill(face) }) }),
    () => goalCheck({ cwd: d, files: [path.join(d, "edit.tsx")], at: "edit", manifest: plan }),
  )
  const soft = r.findings.filter((x) => x.says.endsWith(PLAN_SOFT))
  expect(soft.length).toBeGreaterThan(0)
  expect(soft.every((x) => x.level === "warn" && ["place", "captions", "reading", "frames"].includes(x.check))).toBe(true)
  expect(soft.some((x) => x.check === "place" && /covers a face/.test(x.says))).toBe(true)
  expect(soft.some((x) => x.check === "captions" && /no captions over the talking/.test(x.says))).toBe(true)
  expect(r.findings.filter((x) => x.level === "error")).toEqual([])
  expect(r.passed).toBe(true)
})
