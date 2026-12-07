// components/places.ts: where a clip may start and end in its take (components/points.json, made by the box's prep with
// `raea check TAKE -o NAME.points.json`), and an edge moved into the nearest of them. Put there by the box's prep beside
// Cut.tsx, which uses it.

/** a take's places: where a clip may start (`in`) and where it may end (`out`), [first, last] in the take's seconds */
export type Places = { in: number[][]; out: number[][] };

/** a take's edge (seconds in the take) moved into the nearest place its take may start (`start`) or end, from
 *  points.json, as a frame of the edit (`fps`): the frame inside a place nearest the edge, within REACH; none near, null.
 *  The places are where the render check passes a clip's in or out, read on the take's level as well as its words: a
 *  word's sound often runs on 0.2-0.3 s past where the transcript ends it (12-07, round 54: six cut words in Dutch's
 *  cuts, four in Elfster's, each left there by the word-only clear()) */
/** how far (s) an edge may move to its nearest place: a whole word's length, as the points are worked out (the render
 *  check's WORD_MAX). Where two voices overlap, the nearest clean point can be most of a long word away (12-07, round 55:
 *  Body Shop's 147.23 s inside "This", 146.72-148.03 s, had its place at 148.03 s, 0.803 s off, past the 0.8 s reach this
 *  had, and the render cut the word again); any clean edge is better than one the render check sends back */
export const REACH = 2.5
export function place(at: number, p: Places | undefined, start: boolean, fps: number): number | null {
  let best: number | null = null;
  for (const [a, b] of (start ? p?.in : p?.out) ?? []) {
    const lo = Math.ceil(a * fps - 1e-6);
    const hi = Math.floor(b * fps + 1e-6);
    if (lo > hi) continue;
    const f = Math.min(Math.max(Math.round(at * fps), lo), hi);
    if (Math.abs(f / fps - at) <= REACH && (best === null || Math.abs(f / fps - at) < Math.abs(best / fps - at))) best = f;
  }
  return best;
}
