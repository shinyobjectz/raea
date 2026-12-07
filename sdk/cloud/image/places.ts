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
/** how far (s) inside a place an edge keeps from the place's own ends: the render check hears the export again, and its
 *  words' edges fall 20-40 ms from the take's (12-07, rounds 56 and 57: Elfster's 365.20 s, the first frame of its place
 *  365.18-365.26, cut "I'm" by the export's hearing). A place narrower than twice this is entered at its middle */
export const MARGIN = 0.06
export function place(at: number, p: Places | undefined, start: boolean, fps: number): number | null {
  let best: number | null = null;
  for (const [a, b] of (start ? p?.in : p?.out) ?? []) {
    if (b < a) continue;
    const m = Math.min(MARGIN, (b - a) / 2);
    let lo = Math.ceil((a + m) * fps - 1e-6);
    let hi = Math.floor((b - m) * fps + 1e-6);
    // no frame that far in: the frame nearest the middle, if it's inside the place at all
    if (lo > hi) {
      const mid = Math.round(((a + b) / 2) * fps);
      if (mid < Math.ceil(a * fps - 1e-6) || mid > Math.floor(b * fps + 1e-6)) continue;
      lo = hi = mid;
    }
    const f = Math.min(Math.max(Math.round(at * fps), lo), hi);
    if (Math.abs(f / fps - at) <= REACH && (best === null || Math.abs(f / fps - at) < Math.abs(best / fps - at))) best = f;
  }
  return best;
}
