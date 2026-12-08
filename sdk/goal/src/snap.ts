// A clip of a take moved off the words it cuts: `raea check TAKE IN-OUT` says, under a span that cuts a word, the span
// with each bad edge at the nearest place a clip may start or end (takeGaps, the render check's own rule), so the
// agent puts that span in and is done. 12-08, round 83/84: agents wrote their own loops of raea check over every clip,
// read each ERROR's "nearest boundary" back into their data, and ran them for minutes (Body Shop: three passes that
// never settled, about 4 minutes).

/** how far an edge may move to reach a clean place (s): past it the line said is no longer the one meant */
export const REACH = 2

/** a render puts a clip's edge on a frame (30 fps), up to half a frame off the seconds given: a point is kept a frame
 *  inside its clean range and on that grid. 12-08, round 85: Body Shop's USE ends at 12.12 s and 37.88 s rendered at
 *  12.13 s and 37.87 s, each inside a word, and three prechecks found them again */
export const FRAME = 1 / 30

/** the nearest point to `t` inside any of `ranges` ([from, to] seconds), a frame clear of each range's ends and on the
 *  frame grid where the range is wide enough, or null when none is within REACH */
export function nearest(t: number, ranges: number[][]): number | null {
  let best: number | null = null
  for (const [a, b] of ranges) {
    const m = Math.min(FRAME, (b - a) / 2)
    let c = Math.min(b - m, Math.max(a + m, t))
    const g = Math.round(c / FRAME) * FRAME
    if (g >= a + m - 1e-9 && g <= b - m + 1e-9) c = g
    c = Math.round(c * 1000) / 1000
    if (Math.abs(c - t) <= REACH && (best === null || Math.abs(c - t) < Math.abs(best - t))) best = c
  }
  return best
}

/** the span [tin, tout] with its bad edges moved to the take's clean places (`start`/`end`: which edges cut a word),
 *  or null when an edge has no clean place within REACH or the span would be gone */
export function snapped(tin: number, tout: number, bad: { start: boolean; end: boolean }, gaps: { in: number[][]; out: number[][] }): [number, number] | null {
  const a = bad.start ? nearest(tin, gaps.in) : tin
  const b = bad.end ? nearest(tout, gaps.out) : tout
  if (a === null || b === null || b - a < 0.3) return null
  return [a, b]
}
