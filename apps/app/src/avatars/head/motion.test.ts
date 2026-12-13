// The rig's writes (motion.ts): in raea's window every change to a face's svg draws the whole svg again, so a face at
// rest writes a few times a second, not every frame (Shane 11-14: "the avatar is hella laggy").
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { animate, type HeadState, type Rig } from "./motion"

const OBJECT: Rig = { eyes: { at: [[38.5, 47], [61.5, 47]] }, lids: 19, gaze: 0.55, sprite: { frames: 12 }, glint: [32, 30] }
const PARTS = ["body", "shadow", "eyes", "eye0", "eye1", "lid0", "lid1", "open", "happy", "rim", "glint", "dots", "dot0", "dot1", "dot2", "bang", "spark", "sprite", "frameA", "frameB"]

let frames: ((now: number) => void)[] = []
// one clock for every run: the loop keeps its last frame's time across faces, as a page does
let clock = 1000
beforeEach(() => {
  frames = []
  const g = globalThis as Record<string, unknown>
  g.requestAnimationFrame = (f: (now: number) => void) => (frames.push(f), frames.length)
  g.innerWidth = 1280
  g.innerHeight = 800
})
afterEach(() => {
  frames = []
})

/** a face at `size` in `state` run for `secs` at 60 fps; the writes it made after its first second */
function run(state: HeadState, size: number, secs = 3) {
  let writes = 0
  const part = new Map(PARTS.map((k) => [k, { setAttribute: () => void writes++, style: { setProperty: () => void writes++ } }]))
  const box = { getBoundingClientRect: () => ({ left: 100, top: 100, right: 100 + size, bottom: 100 + size, width: size, height: size }) }
  const stop = animate(OBJECT, () => box as unknown as HTMLElement, (k) => (part.get(k) as unknown as Element) ?? null, () => ({ state, follow: false, listen: false, still: false, live: false }), size)
  let settled = 0
  for (let i = 0; i < secs * 60; i++) {
    const f = frames.shift()
    if (!f) break
    if (i === 60) settled = writes
    f((clock += 1000 / 60))
  }
  stop()
  // the loop's next frame finds no faces and stops, so the next run starts it again
  frames.shift()?.((clock += 1000 / 60))
  return (writes - settled) / (secs - 1)
}

describe("an object face's writes", () => {
  it("at rest, a few a second at 40 and 96 px, not every frame", () => {
    // before: about 7 a frame (the hidden dots, bang and spark moved every frame, and a slow look round in hundredths).
    // Blinks come at random: pinned here to an ordinary one (about 8 a second), then to a double blink every time (about
    // 50), so the count doesn't hang on the draw (it failed now and then in a full run, 11-14)
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5)
    for (const size of [40, 96]) expect(run("idle", size)).toBeLessThan(20)
    random.mockReturnValue(0.05)
    for (const size of [40, 96]) expect(run("idle", size)).toBeLessThan(60)
    random.mockRestore()
  })
  it("thinking still writes its dots every frame they show", () => {
    expect(run("thinking", 40)).toBeGreaterThan(60)
  })
})
