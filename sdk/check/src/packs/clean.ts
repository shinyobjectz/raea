// A clip that cuts a word, said with the span to use in its place: the nearest frames where each bad edge cuts nothing,
// found with the render check's own test (editPoints, as takeGaps runs it over a whole take), so the agent puts the
// numbers in and is done. 12-08, round 88: client D's agent snapped its clips with its own rule (a word's start less 60 ms,
// its end plus 40 ms), which lands inside the next word where words run on, and four prechecks of about 80 s each found
// the same 20 cut words; the faults named a boundary, and the USE span only `raea check TAKE IN-OUT` prints.
import path from "node:path"
import type { Clip } from "../facts.ts"
import type { Levels, Word } from "../media.ts"
import type { Finding } from "../sound.ts"
import { replacement } from "../snap.ts"

/** how far an edge is moved, at most (s): past it the line said is no longer the one meant */
export const REACH = 1.5
/** the stretch of take each test reads past the edge (s) */
const W = 1.5
/** the editPoints a test runs (sound.ts's, passed in: sound.ts imports this file) */
type Test = (c: Clip, fps: number, words: Word[], l: Levels) => Finding[]

/** [a, b] seconds of `l`, read from it (one ffmpeg read for every test) */
export function slice(l: Levels, a: number, b: number): Levels {
  const i = Math.max(0, Math.round((a - l.start) * 100))
  const j = Math.min(l.db.length, Math.round((b - l.start) * 100))
  return { start: l.start + i / 100, db: l.db.slice(i, j), highDb: l.highDb?.slice(i, j) }
}

/** whether a clip's `edge` at `p` (seconds in the take) cuts no word, by the check's own rule */
function clean(edge: "in" | "out", p: number, words: Word[], l: Levels, test: Test): boolean {
  const near = words.filter((w) => w.end >= p - W - 1 && w.start <= p + W + 1)
  if (edge === "in") {
    const f = test({ src: "take", from: 0, to: W * 1000, at: p }, 1000, near, slice(l, p - 0.5, p + W + 0.5))
    return !f.some((x) => x.level === "error" && x.at === 0)
  }
  const w = Math.min(W, p)
  if (w < 0.3) return false
  const f = test({ src: "take", from: 0, to: Math.round(w * 1000), at: p - w }, 1000, near, slice(l, p - w - 0.5, p + 0.5))
  return !f.some((x) => x.level === "error" && x.at !== 0)
}

/** the nearest frame to `t` within REACH where the edge cuts no word, and neither does half a frame either side (a render
 *  puts an edge up to half a frame off the seconds given), short of the clip's other edge; null when there's none */
function cleanEdge(edge: "in" | "out", t: number, other: number, words: Word[], l: Levels, test: Test, fps: number, keeps: (p: number) => boolean): number | null {
  const frame = 1 / fps
  const g = Math.round(t * fps)
  for (let k = 0; k * frame <= REACH; k++) {
    for (const s of k ? [1, -1] : [1]) {
      const p = (g + s * k) * frame
      if (p < 0 || (edge === "in" ? p > other - 0.3 : p < other + 0.3)) continue
      if (keeps(p) && clean(edge, p, words, l, test) && clean(edge, p - frame / 2, words, l, test) && clean(edge, p + frame / 2, words, l, test)) return Math.round(p * 1000) / 1000
    }
  }
  return null
}

/** `found` with each cut word's finding ending in the span to use for its clip (both edges clean), when there is one.
 *  `levels` reads the take's sound over [a, b] seconds */
export function withUse(found: Finding[], c: Clip, fps: number, words: Word[], levels: (a: number, b: number) => Levels, test: Test): Finding[] {
  const cut = found.filter(x => x.level === "error" && (x.kind === "edit-in-word" || x.kind === "edit-on-sound" || x.kind === "fragment"))
  if (!cut.length) return found
  const tin = c.at
  const tout = c.at + (c.to - c.from) / fps
  const badIn = cut.some((x) => x.at === c.from / fps)
  const badOut = cut.some((x) => x.at === c.to / fps)
  const l = levels(Math.max(0, tin - REACH - W - 1), tout + REACH + W + 1)
  const sorted = [...words].sort((p, q) => p.start - q.start)
  const a = badIn ? cleanEdge("in", tin, tout, sorted, l, test, fps, x => !!replacement(tin, tout, x, tout, sorted)) : tin
  if (a === null) return found
  const b = badOut ? cleanEdge("out", tout, a, sorted, l, test, fps, y => !!replacement(tin, tout, a, y, sorted)) : tout
  if (b === null || !replacement(tin, tout, a, b, sorted)) return found
  // The speech level depends on the whole selection. Recheck the actual duration
  // on the composition clock, including the edge that did not move.
  const revised = { ...c, at:a, to:c.from + Math.round((b-a)*fps) }
  if (test(revised, fps, sorted, slice(l, a-0.5, b+0.5)).some(x => x.level === "error")) return found
  const take = path.isAbsolute(c.src) ? path.basename(c.src) : c.src
  const use = `. Use ${take} ${a.toFixed(3)}-${b.toFixed(3)} s for this clip, in place of ${tin.toFixed(2)}-${tout.toFixed(2)}: both edges clean`
  return found.map((x) => (cut.includes(x) ? { ...x, says: x.says.replace(/[.\s]+$/, "") + use } : x))
}
