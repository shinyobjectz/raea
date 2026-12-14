// The scene reader's stills of a whole video (media.ts decode) are the frames showing at each 1/RATE s, so a cut's 30 fps
// export and the look's stills of it (its every 15th frame, made into a 2 fps video: raea cloud's PLACE_SH) are read as
// the same frames for the same seconds (B093: the export was read a quarter second on, and the two disagreed)
import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { decode, RATE } from "../src/media.ts"

/** each still's frame number: the clip's frame N is lit 40 + N*3 of 255 (its Y, read as the full-range JPEG it is; never
 *  black, which a JPEG encoder on Linux keeps as 6, not 0) */
function framesOf(dir: string): number[] {
  return readdirSync(dir)
    .filter((n) => n.endsWith(".jpg"))
    .sort()
    .map((n) => {
      const r = spawnSync("ffmpeg", ["-v", "error", "-i", path.join(dir, n), "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "yuvj444p", "-"])
      expect(r.status).toBe(0)
      return Math.round((r.stdout[0] - 40) / 3)
    })
}

test("a 30 fps export and its every 15th frame as a 2 fps video are read as the same frames: the one showing at each half second", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-same-frames-"))
  try {
    const cut = path.join(d, "cut.mkv")
    const stills = path.join(d, "stills.mkv")
    const enc = ["-c:v", "ffv1"]
    let r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=black:s=64x64:r=30:d=2,format=gray,geq=lum='40+N*3'", ...enc, cut])
    expect(r.status).toBe(0)
    r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", cut, "-vf", `select='not(mod(n,15))',setpts=N/${RATE}/TB`, "-r", String(RATE), ...enc, stills])
    expect(r.status).toBe(0)
    const a = framesOf(decode(cut, true).dir!)
    const b = framesOf(decode(stills, true).dir!)
    expect(a).toEqual([0, 15, 30, 45])
    expect(b).toEqual(a)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
