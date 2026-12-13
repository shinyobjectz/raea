// A scene's drawn frames, kept by range (raea docs/timeline.feature TL10f): a 3D scene the stage can't play at its
// own rate (ray-traced light, a heavy set) plays from frames drawn ahead of the playhead, a few seconds at a time,
// at draft quality. A range is kept under what it is drawn from (sequences.ts rangeSource): the code outside the
// scene's sequences and the sequences on in it. So an edit to one sequence draws again only the ranges it is on,
// an undo plays the frames it had at once, and the store stays under its size, the least recently played going
// first. Drawn in the background, in turn with the feed's stills, and never while a stage is opening.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { prune } from "../draft.ts"
import { withDraftScale, withSegments } from "../edit.ts"
import { once } from "../frames.ts"
import { MEDIA } from "../paths.ts"
import { drawInBackground, enforce, keptDir, keptSource } from "../preview/proxies.ts"
import { frameOf, rangeSource } from "../sequences.ts"

/** how many ranges are kept; they live in the proxy store, under its one limit with the copies (raea
 *  docs/timeline.feature TL10e), and RAEA_SCENE_FRAMES_LIMIT (bytes) caps them alone as well, for a test */
const KEEP = 400
const LIMIT = () => Number(process.env.RAEA_SCENE_FRAMES_LIMIT) || Infinity
export const FRAMES = () => keptDir("frames")

/** The name a range's frames are kept under: the scene's file and what the range is drawn from. */
export function framesKey(abs: string, src: string, window: [number, number]): string {
  return `${sceneOf(abs)}-${createHash("sha1").update(`${abs}\0${rangeSource(src, window)}`).digest("hex").slice(0, 20)}`
}
/** The start of every name a scene's ranges are kept under: its file's path, so they are found and cleared together. */
const sceneOf = (abs: string) => createHash("sha1").update(abs).digest("hex").slice(0, 12)

/** How much the scene's kept ranges take on disk, every state of its file counted. */
export function framesBytes(abs: string): number {
  const dir = FRAMES()
  if (!existsSync(dir)) return 0
  return readdirSync(dir).filter((f) => f.startsWith(`${sceneOf(abs)}-`) && f.endsWith(".mp4")).reduce((n, f) => n + statSync(path.join(dir, f)).size, 0)
}

/** Every range kept for the scene, cleared (the person's own clearing: TL10e); how many went. */
export function framesForget(abs: string): { forgot: number } {
  const dir = FRAMES()
  if (!existsSync(dir)) return { forgot: 0 }
  const mine = readdirSync(dir).filter((f) => f.startsWith(`${sceneOf(abs)}-`) && f.endsWith(".mp4"))
  for (const f of mine) rmSync(path.join(dir, f), { force: true })
  return { forgot: mine.length }
}

/** Which of `windows` are drawn already, without drawing any: the timeline's ready bar after an edit. */
export function framesHeld(abs: string, windows: [number, number][]): { window: [number, number]; media: string }[] {
  const dir = FRAMES()
  const rel = path.relative(MEDIA, dir)
  if (rel.startsWith("..") || path.isAbsolute(rel) || !existsSync(abs)) return []
  const src = readFileSync(abs, "utf8")
  return windows.flatMap((w) => {
    const name = `${framesKey(abs, src, w)}.mp4`
    return existsSync(path.join(dir, name)) ? [{ window: w, media: `${rel.split(path.sep).join("/")}/${name}` }] : []
  })
}

/** The scene's frames from `window[0]` to `window[1]` as a film under /media, drawn now unless they are kept. Null
 *  where the store isn't under the feed's media (nothing serves it). */
export async function frames(abs: string, window: [number, number]): Promise<{ media: string; cached: boolean; window: [number, number] } | null> {
  const dir = FRAMES()
  const rel = path.relative(MEDIA, dir)
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null
  const src = readFileSync(abs, "utf8")
  const total = frameOf(src).total
  const [a, b] = [Math.max(0, Math.round(window[0])), total ? Math.min(total, Math.round(window[1])) : Math.round(window[1])]
  if (!(b > a)) throw new Error("that range of the scene is empty")
  const name = framesKey(abs, src, [a, b])
  const out = path.join(dir, `${name}.mp4`)
  const media = `${rel.split(path.sep).join("/")}/${name}.mp4`
  if (existsSync(out)) {
    // played again: it is the most recently used
    try {
      const now = new Date()
      utimesSync(out, now, now)
    } catch {
      // a read-only store still plays
    }
    return { media, cached: true, window: [a, b] }
  }
  mkdirSync(dir, { recursive: true })
  // which file the name stands for: its ranges go once it is gone (a version discarded, a scene deleted)
  keptSource("frames", sceneOf(abs), abs)
  await once(out, async () => {
    // the scene as it is, cut to the range, in a dotfile beside it (its imports resolve as the scene's do)
    const tmp = path.join(path.dirname(abs), `.raea-frames-${path.basename(abs, ".tsx")}-${name}.tsx`)
    const part = path.join(dir, `.${name}.part.mp4`)
    // drawn smaller than the scene is, laid out as it is (raea docs/lightspeed.feature PF4): fewer pixels traced
    writeFileSync(tmp, withDraftScale(withSegments(src, [[a, b]])))
    try {
      await drawInBackground(["render", tmp, "-o", part, "--quality", "draft"])
      renameSync(part, out)
    } finally {
      rmSync(tmp, { force: true })
      // the part, and what the render wrote beside it
      for (const f of readdirSync(dir)) if (f.startsWith(`.${name}.part`)) rmSync(path.join(dir, f), { force: true })
    }
    prune(dir, KEEP, LIMIT())
    // the store as a whole under its one limit, this range kept
    enforce(out)
  })
  return { media, cached: false, window: [a, b] }
}
