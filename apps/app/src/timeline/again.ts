// A clip found again when an action that waits on the host answers (Change voice, Stabilise, Cutout, Retouch: raea
// docs/timeline.feature TL7k to TL7n, TL8d). The person goes on editing while the host works, so the answer goes on
// the clip as the timeline stands when it comes. A composition's clip ids are its elements' places in the code (seq-N),
// which a split or a delete made meanwhile moves on to another element, so its clip is found by what it plays: its
// file, from where in the file, from when. A clip of the editor's own model keeps its id for as long as it is there.
import { type Clip, clips, find, type Timeline } from "./sdk"

/** The clip an action was asked for, as it was then. */
export interface Asked {
  id: string
  kind: string
  file?: string
  in: number
  start: number
}

const fileOf = (c: Clip): string | undefined => (typeof c.props?.file === "string" ? c.props.file : undefined)

export const askedOf = (c: Clip): Asked => ({ id: c.id, kind: c.kind, file: fileOf(c), in: c.in ?? 0, start: c.start })

export const GONE = "The clip changed while this was being made (moved, trimmed, split or deleted): pick it and do it again"
export const TWO = "Two clips now play the same part of the same file from the same frame: pick the one to change and do it again"

/** The asked-for clip's id in `t`, or why it can't be told apart. `byPlace`: ids are places in the code (a
 *  composition's), so the clip is found by what it plays. */
export function againIn(t: Timeline, a: Asked, byPlace: boolean): { id: string } | { why: string } {
  if (!byPlace) return find(t, a.id) ? { id: a.id } : { why: GONE }
  const same = clips(t).filter((c) => c.kind === a.kind && fileOf(c) === a.file && (c.in ?? 0) === a.in && c.start === a.start)
  return same.length === 1 ? { id: same[0].id } : { why: same.length ? TWO : GONE }
}
