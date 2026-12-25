import { test } from "bun:test"
import assert from "node:assert/strict"
import { cutFaces, smallText, splitsOf } from "../src/packs/frames.ts"

test("the frames pack's measures", () => {
  // frames.ts: a face at the frame's edge for a second is an error, for half a second a warning; a face too small to be
  // someone in the shot is left alone
  const fr = (faces: number[][], seams: [string, number, number][] = []) => ({ w: 540, h: 960, faces, seams })
  const edge = [0, 400, 40, 90, 0.9]
  const whole = [200, 300, 80, 100, 0.9]
  let f = cutFaces([fr([whole]), fr([edge]), fr([edge]), fr([whole]), fr([edge]), fr([[0, 50, 10, 12, 0.9]])])
  assert.deepEqual(f.map((x) => [x.level, x.at, x.until]), [["error", 0.5, 1.5], ["warn", 2, 2.5]])
  assert.match(f[0].says, /left edge/)
  // a hand at the edge the reader half takes for a face (12-05, run 28: 0.79 then 0.65): a warning that says so
  f = cutFaces([fr([[0, 598, 41, 82, 0.79]]), fr([[0, 594, 40, 84, 0.65]]), fr([whole])])
  assert.deepEqual(f.map((x) => [x.level, x.at, x.until]), [["warn", 0, 1]])
  assert.match(f[0].says, /72% sure it's a face/)
  // beside a person's face 130 px tall the hand (0.63 of it) is still doubted; client B's interviewer, cut by the edge
  // at 0.74 and 0.61 but as tall as the face beside him (0.98), is a face: an error
  const guest = [260, 300, 110, 130, 0.95]
  f = cutFaces([fr([[0, 598, 41, 82, 0.79], guest]), fr([[0, 594, 40, 84, 0.65], guest]), fr([guest])])
  assert.deepEqual(f.map((x) => x.level), ["warn"])
  f = cutFaces([fr([[-40, 280, 100, 128, 0.74], guest]), fr([[-40, 282, 98, 127, 0.61], guest]), fr([guest])])
  assert.deepEqual(f.map((x) => [x.level, x.at, x.until]), [["error", 0, 1]])
  assert.doesNotMatch(f[0].says, /sure/)
  // a split screen: a lone line held; a caption's box (two lines close together) isn't one
  assert.deepEqual(splitsOf(fr([], [["h", 480, 0.8]])), [{ axis: "h", at: 480 }])
  assert.deepEqual(splitsOf(fr([], [["h", 446, 0.8], ["h", 513, 0.8]])), [])
  assert.deepEqual(splitsOf(fr([], [["h", 60, 0.9]])), [], "near the edge: a letterbox or a header")
  const seam: [string, number, number][] = [["h", 480, 0.8]]
  f = cutFaces([fr([[200, 430, 80, 50, 0.9]], seam), fr([[200, 430, 80, 50, 0.9]], seam), fr([[200, 430, 80, 50, 0.9]], seam)])
  assert.ok(f.some((x) => x.kind === "face-cut" && /seam/.test(x.says) && x.level === "error"))
  f = cutFaces([fr([[200, 200, 80, 100, 0.9]], seam), fr([[200, 200, 80, 100, 0.9]], seam), fr([[200, 200, 80, 100, 0.9]], seam)])
  assert.deepEqual(f.map((x) => x.kind), ["split"], "one face over a split: a split for nothing")
  f = cutFaces([0, 1, 2].map(() => fr([[200, 200, 80, 100, 0.9], [200, 650, 80, 100, 0.9]], seam)))
  assert.deepEqual(f, [], "two people, one each side")
  // text sizes in pixels of a 1080-wide frame: a 720-wide render's 28 px is 42 px
  const m = (w: number, size: number) => ({ width: w, height: (w * 16) / 9, fps: 30, frames: [{ frame: 0, text: [{ text: "Not for surgeries", size, opacity: 1 }] }] })
  assert.equal(smallText(m(1080, 28))[0].level, "error")
  assert.equal(smallText(m(720, 28))[0].level, "warn")
  assert.deepEqual(smallText(m(1080, 64)), [])
  // 12-07, round 53: an 84 px wordmark in an inline-block pill read as its card's 16 px: its words are drawn in another
  // colour than the card's (inks, none its colour), so the size isn't theirs and isn't checked; an accent span in a line
  // (inks holding the line's own colour too) is still held to its size
  const owned = (inks: string[]) => ({ width: 1080, height: 1920, fps: 30, frames: [{ frame: 180, text: [{ text: "Acme Lemonade", size: 16, opacity: 1, color: "rgb(0, 0, 0)", inks }] }] })
  assert.deepEqual(smallText(owned(["rgb(18, 51, 47)"])), [])
  assert.equal(smallText(owned(["rgb(0, 0, 0)", "rgb(18, 51, 47)"]))[0].level, "error")
  // 12-09, round 103: a 64 px hook read "16 px" (CSS's default) though its two lines were drawn 727 px wide: its letters
  // say about 63 px, so the size is a misreading and isn't checked; a real 16 px line, its letters about as wide as 16
  // px letters are, is still an error
  const hook = (size: number, ink: number[], lines: number) => ({ width: 1080, height: 1920, fps: 30, frames: [{ frame: 0, text: [{ text: "NYC pet parents reveal their last vet bill", size, opacity: 1, color: "rgb(0, 0, 0)", ink, lines }] }] })
  assert.deepEqual(smallText(hook(16, [176.5, 250, 727, 168], 2)), [])
  assert.equal(smallText(hook(16, [300, 250, 370, 20], 1))[0].level, "error")
  assert.deepEqual(smallText(hook(64, [176.5, 250, 727, 168], 2)), [])

})

test("a render with no footage, or no sound, has no faces to read and nothing said to caption", async () => {
  const { footageIn, soundIn } = await import("../src/facts.ts")
  // 12-05: a local 3D shot (no video on any frame, no sound) waited on a scene reader for faces it couldn't have
  const shot = { frames: [{ frame: 0, videos: [], text: [] }], sounds: { clips: [] } }
  assert.equal(footageIn(shot), false)
  assert.equal(soundIn(shot), false)
  assert.equal(footageIn({ frames: [{ frame: 0 }, { frame: 1, videos: [{ src: "take.mp4" }] }] }), true)
  assert.equal(footageIn(null), true, "no manifest: it may show footage")
})

test("a file with no sound track has no words, so the brief's lines are read off the screen", async () => {
  const { audible, words } = await import("../src/media.ts")
  const { execFileSync } = await import("node:child_process")
  const { mkdtempSync } = await import("node:fs")
  const dir = mkdtempSync(`${(await import("node:os")).tmpdir()}/silent-`)
  const f = `${dir}/silent.mp4`
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", f])
  assert.equal(audible(f), false)
  assert.deepEqual(await words(f), [])
})

test.skipIf(process.platform === "win32")("with a farm set, a file is heard by the agent VM's own `raea words`", async () => {
  const { words } = await import("../src/media.ts")
  const { chmodSync, mkdtempSync, writeFileSync } = await import("node:fs")
  const dir = mkdtempSync(`${(await import("node:os")).tmpdir()}/heard-`)
  // the agent VM's `raea` (sdk/cloud image/raea.sh sends `words` to server/words.ts), stood in for: FILE -o OUT
  writeFileSync(`${dir}/raea`, `#!/bin/sh\n[ "$1" = words ] && echo '[{"text":"hi","start_ms":250,"end_ms":500}]' > "$4"\n`)
  chmodSync(`${dir}/raea`, 0o755)
  writeFileSync(`${dir}/take.mp4`, "no probe reads this, so it isn't known to be silent")
  const env = process.env
  const was = { PATH: env.PATH, url: env.RAEA_CLOUD_GPU_URL }
  env.PATH = `${dir}:${was.PATH}`
  env.RAEA_CLOUD_GPU_URL = "http://127.0.0.1:9"
  try {
    assert.deepEqual(await words(`${dir}/take.mp4`), [{ text: "hi", start: 0.25, end: 0.5 }])
  } finally {
    env.PATH = was.PATH
    if (was.url === undefined) delete env.RAEA_CLOUD_GPU_URL
    else env.RAEA_CLOUD_GPU_URL = was.url
  }
})

test("a face at the top edge that lost only its forehead isn't cut; one that lost its eyes is (12-05, run 35 client D)", () => {
  // the reader's boxes in a 540x960 scene, two a second for 1.5 s: the speaker's head cut above the brows reads 1.05-1.07
  // tall for its width (a whole face reads 1.4); a box half that tall has lost the eyes
  const fr = (faces: number[][]) => ({ w: 540, h: 960, faces, seams: [] })
  const brow = cutFaces([fr([[218.5, 0.1, 104.1, 111.1, 0.941]]), fr([[149, 0.4, 99.9, 104.5, 0.941]]), fr([[150, 0.2, 100, 106, 0.94]])])
  assert.equal(brow.length, 0, JSON.stringify(brow))
  const eyes = cutFaces([fr([[218.5, 0.1, 104.1, 60, 0.941]]), fr([[149, 0.4, 99.9, 58, 0.941]]), fr([[150, 0.2, 100, 61, 0.94]])])
  assert.ok(eyes.some((f) => f.level === "error" && f.says.includes("top edge")), JSON.stringify(eyes))
})

test("a face at a side edge is cut when more than 15% of its box is past it; its box's margin and a cheek aren't (12-05, run 39 client B)", () => {
  const fr = (faces: number[][]) => ({ w: 540, h: 960, faces, seams: [] as [string, number, number][] })
  const guest = [243, 308, 89, 122, 0.9]
  // the reader's own boxes for the interviewer at 9.0-10.0 s: 2-5 px of a 72-75 px box past the left edge
  const margin = [[-4.6, 304, 74.5, 105.4, 0.92], [-4.3, 312, 74, 101.4, 0.92], [9.5, 304, 72.8, 107.4, 0.91]]
  assert.deepEqual(cutFaces(margin.map((m) => fr([m, guest]))), [])
  // the same face a third past the edge, and one past the right edge: cut
  const third = cutFaces([0, 1, 2].map(() => fr([[-25, 304, 74, 105, 0.92], guest])))
  assert.deepEqual(third.map((x) => [x.level, x.says.includes("left edge")]), [["error", true]])
  const right = cutFaces([0, 1, 2].map(() => fr([[500, 304, 74, 105, 0.92], guest])))
  assert.ok(right.length === 1 && right[0].says.includes("right edge"), JSON.stringify(right))
  // a reader that holds its box to the frame: a whole face's width for its height touches it, a narrow one is cut
  assert.deepEqual(cutFaces([0, 1, 2].map(() => fr([[0, 304, 74, 105, 0.92], guest]))), [])
  assert.equal(cutFaces([0, 1, 2].map(() => fr([[0, 304, 40, 105, 0.92], guest])))[0]?.level, "error")
})
