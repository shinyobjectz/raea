// Level of detail for the strip (docs/craft-system.md, L): at every zoom each block is wide enough to see and hit.
// Zoomed in, the words track shows words; as they narrow they merge into phrases (broken at pauses and sentence
// ends), and phrases into longer runs, until each block is at least MIN px. Markers closer than a few px fold into one
// that counts them. Spans are frames of the cut.

export interface Span {
  from: number
  to: number
  text: string
  /** the indices of what it holds (words, markers) */
  of: number[]
}

/** below this a block is merged with its neighbour; a label needs LABEL */
export const MIN = 22
export const LABEL = 30

/** Spans merged until each is at least `min` px at `px` pixels a frame. Neighbours merge only across a gap under
 *  `gap` frames, so a long silence stays a silence. */
export function merge(spans: Span[], px: number, min = MIN, gap = Infinity): Span[] {
  const out: Span[] = []
  for (const s of spans) {
    const last = out.at(-1)
    if (last && ((last.to - last.from) * px < min || (s.to - s.from) * px < min) && s.from - last.to < gap) {
      out[out.length - 1] = { from: last.from, to: Math.max(last.to, s.to), text: `${last.text} ${s.text}`, of: [...last.of, ...s.of] }
    } else out.push({ ...s, of: [...s.of] })
  }
  return out
}

/** Words as the strip draws them at this zoom. Merging is local: a word too narrow to see joins its neighbour within
 *  the same breath (no pause over 0.3 s), then what's still too narrow joins across short silences (under 2 s). A
 *  wide word is never swallowed because a short one sits elsewhere. */
export function wordBlocks(words: { text: string; from: number; to: number; i: number }[], px: number, fps: number): Span[] {
  const spans = words.map((w, k) => ({ from: w.from, to: Math.max(w.from + 1, Math.min(w.to, words[k + 1]?.from ?? Infinity)), text: w.text, of: [w.i] }))
  return merge(merge(spans, px, MIN, 0.3 * fps), px, MIN, 2 * fps)
}

/** Markers within `near` px of each other folded into one, placed at the first. */
export function cluster(at: number[], px: number, near = 8): Span[] {
  const order = at.map((a, i) => [a, i] as const).sort((a, b) => a[0] - b[0])
  const out: Span[] = []
  for (const [a, i] of order) {
    const last = out.at(-1)
    if (last && (a - last.to) * px < near) out[out.length - 1] = { ...last, to: a, of: [...last.of, i] }
    else out.push({ from: a, to: a, text: "", of: [i] })
  }
  return out
}
