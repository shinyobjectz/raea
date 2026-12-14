import { test } from "bun:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { RATE, scene, SCENE_EXT, useSender } from "../src/media.ts"
import { placeReport, textOnText, textOver } from "../src/packs/place.ts"

test("the place pack's model", async () => {
  // Text placement (server/place.ts) on three frames of street interviews, read by the farm's scene models
  // (deploy/modal/farm_scene.py; the fixture holds only their boxes and grids): node test/place.ts
  // 11-29 (client D): a caption laid over the dog the shot is about, a checklist on a woman's lap, beside a sign that is the
  // ad's own hook

  const ok = (m: string) => console.log(`ok ${m}`)
  const sc = JSON.parse(readFileSync(new URL("./fixtures/scenes-interview.json", import.meta.url), "utf8"))
  const t = (text: string, x: number, y: number, w: number, h: number) => ({ text, box: [x, y, w, h], ink: [x + 10, y + 6, w - 20, h - 12], opacity: 1, size: 48 })
  const man = (texts: unknown[]) => ({ width: 1080, height: 1920, fps: 30, frames: [{ frame: 0, text: texts }] })

  // c: a woman sitting with her dog; the caption on the dog, the hook over the crowd behind her
  const c = textOver(man([t("$1,000 for one vet visit?", 116, 236, 848, 112), t("He hurt his little", 290, 1335, 630, 90)]), [sc.c], 1)
  assert.equal(c.length, 1, JSON.stringify(c))
  // a face or a sign is an error (Shane's rule list, 12-05); the dog, a warning that names the clear place
  assert.equal(c[0].level, "warn")
  assert.match(c[0].says, /“He hurt his little” covers a dog/)
  const top = Number(/top (\d+) px/.exec(c[0].says)?.[1])
  // the dog ends at 1373 px; the app's bottom zone (420 px, sdk/video zones.ts) leaves 1373-1500 for a 90 px line
  assert.ok(top >= 1370 && top + 90 <= 1500, `moved below the dog and above the app's caption zone, not ${top}`)
  ok("a caption over the dog is a warning, moved to the clear ground under it; the hook over passers-by is fine")

  // a: a checklist on a woman's lap, a sign under her, a man standing behind: no clear place for a block that size
  const a = textOver(man([t("✓ 24/7 virtual vet care", 256, 1044, 568, 80), t("✓ Price-matched Rx", 280, 1130, 520, 76), t("✓ Free delivery", 336, 1214, 410, 76)]), [sc.a], 1)
  assert.equal(a.length, 1, "the checklist's three lines are one block")
  assert.match(a[0].says, /and the 2 lines under it\) covers a person in the shot/)
  assert.match(a[0].says, /no place of its size is clear/)
  ok("a checklist on a person is said once for its block, and that no place its size is clear")

  // the clearest places for a caption in a: never on the sign, which is the ad's hook
  const pa = placeReport("a.jpg", [sc.a], [840, 110])
  assert.ok(pa.places.length >= 2)
  assert.ok(!pa.places[0].covers.includes("words in the shot (a sign)"), JSON.stringify(pa.places[0]))
  // and never in the app's header (220 px, sdk/video zones.ts): its clear band over the passers-by at 134 px was in it
  assert.ok(pa.places.every((p) => p.top >= 220), JSON.stringify(pa.places))
  ok("raea make place keeps a caption off the sign in the shot")

  // a caption over a sign's top edge, its words all read, is a warning (12-05, run 28's client D: "Would" and "this." on
  // the edge of a handwritten sign): 30% of the words' box hidden makes it "words in the shot", an error
  const signed = { w: 540, h: 960, grid: { cols: 27, rows: 48, people: Array(48).fill("0".repeat(27)) }, faces: [], things: [[60, 520, 420, 70, "text", 0.95], [60, 600, 420, 70, "text", 0.95]] }
  const onEdge = textOver(man([t("Would", 400, 950, 280, 110)]), [signed], 1)
  assert.ok(onEdge.every((x) => x.level === "warn" && /the edge of a sign/.test(x.says)), JSON.stringify(onEdge))
  ok("a caption over a sign's edge is a warning")

  // b: a woman filling the frame; a caption over her coat is at most a warning
  const b = textOver(man([t("Did you know you", 272, 1344, 536, 88)]), [sc.b], 1)
  assert.ok(b.every((x) => x.level === "warn"), JSON.stringify(b))
  ok("a caption over a person who fills the frame is at most a warning")

  // a: a caption across the woman's body with clear ground above her: a warning that names the place, never an error
  // (12-01: errors here had an agent cropping interview shots and rendering again for hours)
  for (const y of [300, 400, 500]) {
    const d = textOver(man([t("Did you know you", 480, y, 536, 88)]), [sc.a], 1).filter((x) => /covers a person in the shot (at|from)/.test(x.says))
    assert.ok(d.length === 1 && d[0].level === "warn", JSON.stringify(d))
  }
  // the only clear band in a was in the app's header (sdk/video zones.ts), so it says no place its size is clear
  assert.match(textOver(man([t("Did you know you", 480, 400, 536, 88)]), [sc.a], 1)[0].says, /covers a person in the shot at 0\.0 s, and no place of its size is clear/)
  ok("a caption over a body with clearer ground elsewhere is a warning with the place said")

})

test("a video's scene reading is kept beside it and read again only when the video is newer", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-scene-kept-"))
  const cut = path.join(d, "a_b_c_v1_9x16.mp4")
  writeFileSync(cut, "not a real video")
  const kept = { rate: RATE, side: 540, pick: "up", faces: [null], scenes: [{ w: 540, h: 960, grid: { cols: 1, rows: 1, people: ["0"] }, things: [], faces: [] }] }
  writeFileSync(path.join(d, `a_b_c_v1_9x16.${SCENE_EXT}`), JSON.stringify(kept))
  let asked = 0
  useSender(async () => (asked++, { status: 500, ok: false, text: "" }))
  delete process.env.RAEA_CLOUD_GPU_URL
  // no farm here at all, and the reading still comes back: from beside the file
  const r = await scene(cut)
  assert.equal(r.scenes.length, 1)
  assert.equal(r.rate, RATE)
  assert.equal(asked, 0)
  // a reading at named seconds is never the whole file's
  await assert.rejects(scene(cut, [1, 2]), /no scene reader/)
})

test("a face the reader doubts doesn't make a caption over a coat an error (12-05, run 34 client D: 0.675 on the gloves)", () => {
  // a speaker filling a 9:16 frame (540x960 scene), her face high; a caption low, over her coat, where the reader also
  // saw a "face" at 0.675. Over the body alone the caption is a warning; the same box read at 0.95 is an error
  const cols = 9, rows = 16
  const people = Array.from({ length: rows }, (_, r) => (r >= 2 ? "9".repeat(cols) : "0".repeat(cols)))
  const sceneWith = (score: number) => ({
    w: 540, h: 960, grid: { cols, rows, people },
    things: [[0.6, 72.1, 526.1, 879.6, "person", 0.912]],
    faces: [[197.5, 175.1, 131.8, 188.8, "face", 0.947], [5, 522.2, 203.4, 291.7, "face", score]],
  }) as any
  const manifest = { width: 1080, height: 1920, fps: 30, frames: [{ frame: 0, text: [{ text: "that's still your", box: [100, 1420, 880, 110], ink: [120, 1430, 840, 90] }] }] }
  const doubted = textOver(manifest, [sceneWith(0.675)], 2)
  const sure = textOver(manifest, [sceneWith(0.95)], 2)
  assert.ok(!doubted.some((f) => f.level === "error"), JSON.stringify(doubted))
  assert.ok(sure.some((f) => f.level === "error" && f.says.includes("a face")), JSON.stringify(sure))
})

test("the edit's own texts drawn over each other are an error, one a pair; lines of a block that touch are not", () => {
  const frame = (n: number, text: { text: string; ink: number[]; allowOverlap?: boolean }[]) => ({ frame: n, text })
  const hook = { text: "Asking strangers what they really think", ink: [90, 1180, 840, 150] }
  const cap = { text: "interview you,", ink: [260, 1300, 520, 70] }
  const line1 = { text: "Care that's", ink: [100, 600, 700, 80] }
  const line2 = { text: "always there.", ink: [100, 682, 650, 80] }
  const m = { fps: 30, width: 1080, height: 1920, frames: [0, 6, 12, 18, 24, 30, 36].map((n) => frame(n, [hook, cap, line1, line2])) }
  const f = textOnText(m, 5)
  assert.equal(f.length, 1)
  assert.equal(f[0].level, "error")
  assert.match(f[0].says, /“Asking strangers .*” and “interview you,” are drawn over each other from 0\.0 s to 1\.2 s/)
  assert.deepEqual(textOnText({ ...m, frames: m.frames.map((fr) => ({ ...fr, text: [{ ...hook, allowOverlap: true }, cap] })) }, 5), [])
})

test("word spans nearer than a word space as drawn are one error for every text; a word space apart is not", () => {
  // 12-14, a street round's captions: 72 px word spans 16 px apart, the word being said scaled into the gap
  const cap = (text: string, apart: number) => ({ text, ink: [200, 1400, 600, 76], size: 72, apart })
  const frames = [0, 6, 12, 18].map((n, i) => ({ frame: n, text: [i < 2 ? cap("your dog's best", 3) : cap("What's her name?", -2)] }))
  const f = textOnText({ fps: 30, width: 1080, height: 1920, frames }, 5)
  assert.equal(f.length, 1, JSON.stringify(f))
  assert.equal(f[0].kind, "words-touching")
  assert.equal(f[0].level, "error")
  assert.match(f[0].says, /in 2 texts: “your dog's best” at 0\.0 s, “What's her name\?” at 0\.4 s\./)
  assert.deepEqual(textOnText({ fps: 30, width: 1080, height: 1920, frames: frames.map((fr) => ({ ...fr, text: [cap("plain words apart", 16)] })) }, 5), [])
})
