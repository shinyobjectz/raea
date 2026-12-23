// Air gaps: the silences between words, measured and cut safely (11-30, Shane: "measuring and cutting air gaps safely
// would be good, especially in a hook. It CANNOT destroy words as sometimes air gaps can, but generally having an
// automated air gap cleanup would be solid ... for social media content or ads, especially if it is at all trying to look
// organic").
//
//   airGaps(words)            every gap between words, with how long it is and whether it's in the hook
//   tighten(words, options)   the spans of the source to keep: each gap longer than allowed cut down to `pad` either side
//                             of its words, the lead-in before the first word too
//
// What keeps a word whole: a cut lies only between two words, never closer than `pad` to either; words that overlap or
// touch are never cut between; and with `levels` (the take's level every 10 ms, raea goal's levels()), each cut is pulled
// in from either end until it's quiet there, `quiet` dB under the speech, because a transcript's word ends are often
// early (a trailing "s", a breath into the next word) and that's how a cut clips a word.

import { pct, quietUnder } from "./heard";

/** a word as raea words writes it (start_ms, end_ms) or as seconds (start, end) */
export type GapWord = { text: string; start?: number; end?: number; start_ms?: number; end_ms?: number }
export type Span = { from: number; to: number }
export type Gap = Span & { seconds: number; hook: boolean; after: string; before: string }

export interface TightenOptions {
  /** the longest gap left as it is, in the body (s): 0.25 by default, the pace of an edited social cut */
  gap?: number
  /** the hook's first seconds, where gaps are held tighter (s): 3 */
  hook?: number
  /** the longest gap left in the hook (s): 0.15 */
  hookGap?: number
  /** what's kept either side of a cut, so a word's onset and tail stay whole (s): 0.08 */
  pad?: number
  /** the shortest cut worth making (s): 0.06 */
  least?: number
  /** cut the silence before the first word down to `pad`: true (a hook starts on its first word) */
  lead?: boolean
  /** the source's level every 10 ms (dB): a cut ends where the sound is still within `quiet` dB of the speech */
  levels?: number[]
  /** how far under the speech counts as quiet (dB): 18 */
  quiet?: number
}

const secs = (w: GapWord, k: "start" | "end") => (typeof w[k] === "number" ? (w[k] as number) : ((w[`${k}_ms`] as number | undefined) ?? 0) / 1000)

/** the words in time order, as seconds */
function timed(words: readonly GapWord[]) {
  return words.map((w) => ({ text: w.text, start: secs(w, "start"), end: secs(w, "end") })).filter((w) => w.end > w.start).sort((a, b) => a.start - b.start)
}

/** every gap between two words (and the lead-in before the first), longest first not implied: in time order */
export function airGaps(words: readonly GapWord[], hook = 3): Gap[] {
  const w = timed(words)
  const out: Gap[] = []
  if (w.length && w[0].start > 0) out.push({ from: 0, to: w[0].start, seconds: w[0].start, hook: true, after: "", before: w[0].text })
  for (let i = 1; i < w.length; i++) {
    const from = w[i - 1].end, to = w[i].start
    if (to > from) out.push({ from, to, seconds: to - from, hook: from < hook, after: w[i - 1].text, before: w[i].text })
  }
  return out
}

/** Sustained speech-level sound inside a transcript gap. A missing timestamp is not evidence of silence.
 *  Ignore isolated peaks and leave 40 ms at the edges for normal timestamp jitter. */
export function audibleGap(db: number[], speech: number, from: number, to: number, start = 0): number[] | null {
  if (!(speech > -85) || to-from < 0.16) return null
  const lo = Math.max(0, Math.ceil((from-start)*100)+4)
  const hi = Math.min(db.length, Math.floor((to-start)*100)-4)
  // Interviewees can be quieter than the host. Compare to the reply itself, with
  // a bounded adjustment so room tone alone cannot become the reference.
  const reply = db.slice(hi+4, hi+44)
  if (reply.length >= 20) speech = Math.min(speech,Math.max(speech-8,pct(reply,0.8)))
  const under = quietUnder(pct(db.slice(lo, hi), 0.1), speech)
  // Scattered peaks in a long pause must not combine into one utterance.
  // Require 80 ms of sound within 160 ms, including the first and last peaks
  // of each cluster. Follow quieter syllables, but never chain isolated clicks.
  let first = -1, last = -1
  const recent: number[] = []
  for (let i=lo; i<hi; i++) {
    if (db[i] <= under) continue
    recent.push(i)
    if (recent.length > 8) recent.shift()
    if (recent.length < 8 || i-recent[0] >= 16) continue
    if (first < 0) first = recent[0]
    last = i
  }
  if (first < 0) return null
  const active = (i:number) => db[i] > Math.min(under,speech-18)
  for (let i = first-1; i >= lo && first-i <= 20; i--) if (active(i) && active(i+1)) first = i
  for (let i = last+1; i < hi && i-last <= 20; i++) if (active(i) && active(i-1)) last = i
  return [start+(first-4)/100, start+(last+5)/100]
}

/** the spans of the source to keep, and the cuts that make them; `saved` is the seconds taken out */
export function tighten(words: readonly GapWord[], o: TightenOptions = {}): { keep: Span[]; cuts: Span[]; saved: number } {
  const { gap = 0.25, hook = 3, hookGap = 0.15, pad = 0.08, least = 0.06, lead = true, levels, quiet = 18 } = o
  const w = timed(words)
  if (!w.length) return { keep: [], cuts: [], saved: 0 }
  const end = w[w.length - 1].end + pad
  // the speech's level: its loud end, over the words
  const speech = levels ? pct(w.flatMap((x) => levels.slice(Math.floor(x.start * 100), Math.ceil(x.end * 100))), 0.8) : 0
  const loud = (t: number) => !!levels && (levels[Math.floor(t * 100)] ?? -100) > speech - quiet
  const cuts: Span[] = []
  const cut = (a: number, b: number, from: number, to: number) => {
    // pulled in from either end while it's still loud there (a word the transcript ended early)
    if (levels) {
      // Decide on the whole original gap before trimming either edge. A dip within
      // a long syllable must not become the apparent end of a silent interval.
      const band = audibleGap(levels, speech, from, to)
      if (band) {
        if (band[0] <= a) a = Math.max(a, band[1])
        else b = Math.min(b, band[0])
      }
      while (a < b && loud(a)) a += 0.01
      while (b > a && loud(b - 0.01)) b -= 0.01
    }
    if (b - a >= least) cuts.push({ from: +a.toFixed(3), to: +b.toFixed(3) })
  }
  if (lead && w[0].start - pad > 0) cut(0, w[0].start - pad, 0, w[0].start)
  for (let i = 1; i < w.length; i++) {
    const a = w[i - 1].end, b = w[i].start
    // what's left of the gap: the allowed gap, never less than a pad on each word
    const left = Math.max(a < hook ? hookGap : gap, 2 * pad)
    if (b - a > left) cut(a + left / 2, b - left / 2, a, b)
  }
  const keep: Span[] = []
  let at = 0
  for (const c of cuts) {
    if (c.from > at) keep.push({ from: +at.toFixed(3), to: c.from })
    at = c.to
  }
  if (end > at) keep.push({ from: +at.toFixed(3), to: +end.toFixed(3) })
  return { keep, cuts, saved: +cuts.reduce((n, c) => n + c.to - c.from, 0).toFixed(3) }
}
