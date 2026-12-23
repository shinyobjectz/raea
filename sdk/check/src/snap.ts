// A clip of a take moved off the words it cuts: `raea check TAKE IN-OUT` says, under a span that cuts a word, the span
// with each bad edge at the nearest place a clip may start or end (takeGaps, the render check's own rule), so the
// agent puts that span in and is done. 12-08, round 83/84: agents wrote their own loops of raea check over every clip,
// read each ERROR's "nearest boundary" back into their data, and ran them for minutes (client B: three passes that
// never settled, about 4 minutes).

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { cutLine, middle, selectedWords, tailOpen, type Heard } from "../../video/src/heard.ts"
import { TAKE_CHECK_VERSION } from "./sound.ts"

/** how far an edge may move to reach a clean place (s): past it the line said is no longer the one meant */
export const REACH = 2

/** a render puts a clip's edge on a frame (30 fps), up to half a frame off the seconds given: a point is kept a frame
 *  inside its clean range and on that grid. 12-08, round 85: client B's USE ends at 12.12 s and 37.88 s rendered at
 *  12.13 s and 37.87 s, each inside a word, and three prechecks found them again */
export const FRAME = 1 / 30

/** the nearest point to `t` inside any of `ranges` ([from, to] seconds), a frame clear of each range's ends and on the
 *  frame grid where the range is wide enough, or null when none is within REACH */
export function nearest(t: number, ranges: number[][], allow?: (at: number) => boolean): number | null {
  let best: number | null = null
  for (const [a, b] of ranges) {
    // Leave a little room for a fading word when the measured pause allows it.
    const m = Math.min(3 * FRAME, (b - a) / 2)
    let c = Math.min(b - m, Math.max(a + m, t))
    const g = Math.round(c / FRAME) * FRAME
    if (g >= a + m - 1e-9 && g <= b - m + 1e-9) c = g
    c = Math.round(c * 1000) / 1000
    if (Math.abs(c - t) <= REACH && (best === null || Math.abs(c - t) < Math.abs(best - t)) && (!allow || allow(c))) best = c
  }
  return best
}

/** A quiet frame between words can still be in the middle of a thought. Check
 * only the edges we move, leaving intentional joins at the other edge alone. */
export function replacement(tin: number, tout: number, a: number | null, b: number | null, words: readonly Heard[]): [number, number] | null {
  if (a === null || b === null || b - a < 0.3) return null
  if (selectedWords(words, tin, tout).some(w => middle(w) < a || middle(w) >= b)) return null
  if (a !== tin && tailOpen(words, a, b)) return null
  if (b !== tout && cutLine([...words].sort((x, y) => x.start - y.start), a, b)) return null
  return [a, b]
}

/** the span [tin, tout] with its bad edges moved to the take's clean places (`start`/`end`: which edges cut a word),
 *  or null when an edge has no clean place within REACH or the span would be gone */
export function snapped(tin: number, tout: number, bad: { start: boolean; end: boolean }, gaps: { in: number[][]; out: number[][] }, words: readonly Heard[]): [number, number] | null {
  const a = bad.start ? nearest(tin, gaps.in, x => !!replacement(tin, tout, x, tout, words)) : tin
  if (a === null) return null
  const b = bad.end ? nearest(tout, gaps.out, y => !!replacement(tin, tout, a, y, words)) : tout
  return replacement(tin, tout, a, b, words)
}

/** a take's clean places (`find`, takeGaps), kept on disk under the take's path, size and time and its words' size
 *  and time, so a second `raea check TAKE IN-OUT` on the same take reads them. 12-08, round 89: client B's agent
 *  checked about 20 clips a call each, each call finding its take's places again (8.7 s of a call's 8.7 s; three spans
 *  in one call 9.8 s), and its step passed 3 minutes and was stopped */
export async function keptGaps(abs: string, find: (abs: string) => Promise<{ in: number[][]; out: number[][] }>, dir = path.join(os.tmpdir(), "raea-take-points")) {
  const words = `${abs.slice(0, abs.length - path.extname(abs).length)}.words.json`
  const mark = (f: string) => (existsSync(f) ? `${statSync(f).size}:${statSync(f).mtimeMs}` : "-")
  const file = path.join(dir, `${createHash("sha1").update(`take-${TAKE_CHECK_VERSION}|${abs}|${mark(abs)}|${mark(words)}`).digest("hex")}.json`)
  try {
    const g = JSON.parse(readFileSync(file, "utf8"))
    if (Array.isArray(g?.in) && Array.isArray(g?.out)) return g as { in: number[][]; out: number[][] }
  } catch {}
  const g = await find(abs)
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify(g))
  } catch {}
  return g
}
