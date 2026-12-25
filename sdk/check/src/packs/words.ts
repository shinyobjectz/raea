// The words pack (docs/goal.feature MK37; raea cloud's words check of 11-25): whether an export says what its cut meant
// it to, word by word. raea hears the export (raea words; the farm's Whisper in an agent VM) and holds it to the lines its cut
// should say, OUT.lines.txt beside it: a word missing or cut short is an error; a word heard differently, speech fading
// under a crossfade, or a word running into the first or last frame is a warning (Shane, 11-25: "cuts where it applies
// crossfades on audio that make it so you can't hear it, and cuts where it will cut early over someone speaking").
// Without explicit lines use the selected dialogue, independently of the export.
import { existsSync, readFileSync } from "node:fs"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { stem, Unmet, type Word } from "../media.ts"
export { norm } from "../dialogue.ts"
import { editTimes, placedWords, norm, cutShort } from "../dialogue.ts"
import { ENDS, interrupted, JITTER } from "../../../video/src/heard.ts"
import { asDigits } from "./numbers.ts"
import { quote } from "../text.ts"

export type Finding = { level: "error" | "warn" | "note"; kind: "missing" | "clipped" | "changed" | "faded" | "edge" | "extra" | "repeat"; at: number | null; says: string }

/** the lines' words and the heard words aligned (longest common subsequence), as pairs: [expected index | -1, heard index | -1] */
export function align(want: string[], heard: string[]): [number, number][] {
  const n = want.length
  const m = heard.length
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = want[i] === heard[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: [number, number][] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (want[i] === heard[j]) out.push([i++, j++])
    // a word for a word costs the alignment nothing: kept side by side, so a word heard cut short reads as one
    else if (L[i + 1][j + 1] === L[i][j]) out.push([i++, -1], [-1, j++])
    else if (L[i + 1][j] >= L[i][j + 1]) out.push([i++, -1])
    else out.push([-1, j++])
  }
  while (i < n) out.push([i++, -1])
  while (j < m) out.push([-1, j++])
  return out
}

/** the expected lines against what was heard */
export function compare(lines: string, heard: Word[]): Finding[] {
  const wantRaw = lines.split(/\s+/).filter((w) => norm(w))
  const want = wantRaw.map(norm)
  const got = heard.map((w) => norm(w.text))
  const pairs = align(want, got)
  const out: Finding[] = []
  // Escalate consecutive substitutions. A dropped word already has its own
  // error, so a replacement must not add a second count for that word.
  const changed = new Set<number>()
  let run = 0
  for (const [i,j] of pairs) {
    if (i < 0) continue
    run = j < 0 ? run+1 : 0
    if (run >= 3) for (let k=i-2;k<=i;k++) changed.add(k)
  }
  const replacement = (i:number, j:number, h:Word):Finding => {
    if (cutShort(want[i],got[j])) return {level:"error", kind:"clipped", at:h.start, says:`"${wantRaw[i]}" is cut short: heard "${h.text}" at ${h.start.toFixed(2)} s. Move the cut into the gap after the word`}
    return {level:changed.has(i) ? "error" : "warn", kind:"changed", at:h.start, says:`"${wantRaw[i]}" heard as "${h.text}" at ${h.start.toFixed(2)} s. Check the full exchange against the script.`}
  }
  // a missing word next to an extra one is one word heard differently (or cut short): pair them up
  for (let k = 0; k < pairs.length; k++) {
    const [i, j] = pairs[k]
    if (i >= 0 && j >= 0) continue
    const next = pairs[k + 1]
    if (i >= 0 && next && next[0] < 0 && next[1] >= 0) {
      const h = heard[next[1]]
      out.push(replacement(i,next[1],h))
      k++
      continue
    }
    if (i < 0 && next && next[0] >= 0 && next[1] < 0) {
      const h = heard[j]
      out.push(replacement(next[0],j,h))
      k++
      continue
    }
    if (i >= 0) {
      // where it should have been: after the last word heard before it
      const before = pairs.slice(0, k).reverse().find((p) => p[1] >= 0)
      const at = before ? heard[before[1]].end : 0
      out.push({ level: "error", kind: "missing", at, says: `"${wantRaw[i]}" isn't heard (expected near ${at.toFixed(2)} s): a cut, a fade or the mix took it` })
    } else out.push({ level: "note", kind: "extra", at: heard[j].start, says: `"${heard[j].text}" at ${heard[j].start.toFixed(2)} s isn't in the lines` })
  }
  return out
}

/** Longest sequence of matching words within one second of their source spans.
 *  Each chain length keeps the earliest ending match. Scan candidates backwards
 *  so a repeated word cannot match twice. No whole-film alignment matrix. */
function matches(want: Word[], got: Word[]): [number, number][] {
  type Match = { i: number; j: number; previous?: Match }
  const last: Match[] = []
  const keys = got.map(w => norm(w.text))
  let left = 0
  for (const [i, w] of want.entries()) {
    while (left < got.length && got[left].end < w.start - 1) left++
    let right = left
    while (right < got.length && got[right].start <= w.end + 1) right++
    const key = norm(w.text)
    for (let j = right - 1; j >= left; j--) {
      if (keys[j] !== key) continue
      let lo = 0, hi = last.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (last[mid].j < j) lo = mid + 1
        else hi = mid
      }
      if (last[lo]?.j !== j) last[lo] = { i, j, previous:last[lo-1] }
    }
  }
  const matched: [number, number][] = []
  for (let m = last.at(-1); m; m = m.previous) matched.push([m.i, m.j])
  return matched.reverse()
}

/** Only flag a repeated explanation when a cut separates the two sentences.
 *  Short responses, overlapping guests and a deliberately scripted echo are left alone. */
function continuity(plan: Word[], edges: number[]): Finding[] {
  const out: Finding[] = []
  let prior: Word[] = [], start = 0
  for (let i = 0; i < plan.length; i++) {
    const last = plan[i], next = plan[i+1]
    if (interrupted(last.text) && edges.some(t => t > 0 && Math.abs(last.end-t) <= .16 && (!next || next.start >= t-JITTER)))
      out.push({level:"error", kind:"clipped", at:last.end, says:`The assembled line breaks off on “${last.text}” at ${last.end.toFixed(2)} s. Check the source beyond this edit.`})
    if (!ENDS.test(last.text)) continue
    const sentence = plan.slice(start,i+1)
    const first = sentence[0], end = prior.at(-1)
    if (end && prior.length >= 4 && sentence.length >= prior.length && sentence.length <= prior.length + 1
      && first.start >= end.end - JITTER && first.start - end.end <= 1
      && edges.some(t => t > 0 && end.end - .15 <= t && t <= first.start + .15)
      && prior.every((w,k) => norm(w.text) === norm(sentence[sentence.length-prior.length+k].text))) {
      const line = quote(prior.map(w => w.text).join(" "), 100)
      out.push({level:"error", kind:"repeat", at:first.start, says:`“${line}” plays twice across the edit near ${first.start.toFixed(2)} s. Keep one explanation or include the intended repetition in the spoken script.`})
    }
    prior = sentence
    start = i+1
  }
  return out
}

/** Compare two independently recognized recordings. An isolated spelling change
 *  is weak evidence. A lost phrase or a short, extra syllable at an edit needs
 *  review. Match locally so another occurrence of a line can't fill the gap. */
export function compareTimeline(plan: Word[], heard: Word[], edges: number[]): Finding[] {
  const words = (ws: Word[]) => asDigits(ws).filter(w => norm(w.text))
  const want = words(plan), got = words(heard)
  const out = continuity(plan, edges)
  if (!want.length) return out
  const phrase = (ws: Word[]) => ws.map(w => w.text).join(" ")
  const atEdge = (w: Word) => edges.find(t => t > 0 && Math.min(Math.abs(t-w.start), Math.abs(t-w.end)) <= JITTER)
  let a = 0, b = 0
  for (const [i, j] of [...matches(want, got), [want.length, got.length]]) {
    const expected = want.slice(a,i), actual = got.slice(b,j)
    const first = expected[0], prev = want[a-1]
    a = i+1
    b = j+1
    if (!expected.length && !actual.length) continue
    const text = phrase(expected)
    if (norm(text) === norm(phrase(actual))) continue
    const sentence = (!prev || ENDS.test(prev.text)) && expected.some(w => ENDS.test(w.text))
    const entry = first && atEdge(first) !== undefined
    const shortened = expected.length === 1 && actual.length === 1 && cutShort(norm(text),norm(actual[0].text))
    if (expected.length >= 3 || (sentence && !actual.length && norm(text).length > 1) || (expected.length >= 2 && (sentence || entry)) || (entry && shortened) || (first && !got.length)) {
      // Overlapping guests often appear twice in a source transcript and once
      // in the mix. Keep the discrepancy for review without declaring a dropout.
      const overlaps = prev && prev.end - first.start > JITTER + 1e-6
      const at = first.start
      out.push({ level:overlaps ? "warn" : "error", kind:"missing", at, says:`The export did not match “${quote(text,100)}” near ${at.toFixed(2)} s. Compare the selected dialogue with the final mix before review.` })
    }
    if (actual.length > expected.length) for (const w of actual) {
      if (w.end - w.start > 0.2 || w.end <= w.start) continue
      const at = atEdge(w)
      if (at === undefined) continue
      out.push({ level:"error", kind:"extra", at, says:`The export heard an unexpected “${w.text}” at the edit at ${at.toFixed(2)} s. Check for a piece of the neighbouring line and keep or remove the whole word.` })
    }
  }
  return out
}

// A recognizer can complete a clipped phrase in both the prepared dialogue
// and the mix. A near-zero word amid three consecutive words in under a
// quarter second at a cut is not reliable evidence that the phrase survived.
// Require sequential words, so overlapping speakers do not count.
function compressedPhrases(heard: Word[], edges: number[]): Finding[] {
  const words = heard.filter(w => norm(w.text))
  const out: Finding[] = []
  for (let i = 2; i < words.length; i++) {
    const last = words[i], first = words[i-2], middle = words[i-1]
    if (last.end-first.start > .24 || first.end > middle.start || middle.end > last.start) continue
    const group = [first,middle,last]
    if (!group.some(w => w.end-w.start <= JITTER+1e-6) || norm(group.map(w => w.text).join("")).length < 6) continue
    const at = edges.find(t => t > 0 && t >= first.start-JITTER && t <= last.end+JITTER)
    if (at === undefined || out.at(-1)?.at === at) continue
    const line = group.map(w => w.text).join(" ")
    out.push({ level:"error", kind:"clipped", at, says:`“${line}” was transcribed in ${Math.round((last.end-first.start)*1000)} ms at the edit at ${at.toFixed(2)} s. Listen against the source for an incomplete line before accepting these words.` })
  }
  return out
}

/** speech that fades under a crossfade: inside the heard words, a run of 120 ms or more at least 14 dB under the speech's
 *  own median, that comes back up within the same word or the next (a fade out and in across a cut). And a word running
 *  into the first or last 40 ms of the piece, which is speech cut by the piece's own edge */
export function fades(db: number[], heard: Word[], seconds: number): Finding[] {
  const inside: number[] = []
  for (const w of heard) for (let f = Math.floor(w.start * 100); f < Math.min(db.length, Math.ceil(w.end * 100)); f++) inside.push(db[f])
  if (inside.length < 20) return []
  const median = [...inside].sort((a, b) => a - b)[Math.floor(inside.length / 2)]
  const out: Finding[] = []
  const quiet = (f: number) => db[f] < median - 14
  let lastAt = -9
  for (let n = 0; n < heard.length; n++) {
    const w = heard[n]
    const a = Math.floor(w.start * 100)
    const b = Math.min(db.length, Math.ceil(w.end * 100))
    // a dip that comes back up inside the word: a fade out and in across a join. One that runs on to the word's end is
    // the word trailing off (Whisper's spans take in the quiet after a word), not a fade
    let run = 0
    let deepest = 0
    for (let f = a; f < b; f++) {
      if (quiet(f)) {
        run++
        deepest = Math.max(deepest, median - db[f])
        continue
      }
      if (run >= 12 && db[f] > median - 8 && f / 100 - lastAt > 1) {
        lastAt = f / 100
        out.push({ level: "warn", kind: "faded", at: (f - run) / 100, says: `"${w.text}" at ${w.start.toFixed(2)} s dips ${deepest.toFixed(0)} dB under the speech for ${run * 10} ms and comes back: a crossfade or fade over speech? Dialogue joins are hard cuts in the gap between words, with fades of 20 ms at most` })
      }
      run = 0
      deepest = 0
    }
  }
  const first = heard[0]
  const last = heard[heard.length - 1]
  // Whisper puts a first word at 0 whether or not it's cut: only a sound already at speech level on the first (or last)
  // 30 ms is speech the edge cut into
  const loud = (fs: number[]) => fs.length > 0 && fs.every((f) => db[f] !== undefined && db[f] > median - 8)
  const n0 = db.length
  if (first && first.start < 0.04 && loud([0, 1, 2])) out.push({ level: "warn", kind: "edge", at: 0, says: `the first word "${first.text}" starts on the first frame: is its start cut off?` })
  if (last && seconds - last.end < 0.04 && loud([n0 - 3, n0 - 2, n0 - 1])) out.push({ level: "warn", kind: "edge", at: last.end, says: `the last word "${last.text}" runs to the last frame: is its end cut off?` })
  return out
}

/** the lines a file's cut should say: OUT.lines.txt beside it */
export const linesOf = (abs: string) => [`${stem(abs)}.lines.txt`, `${abs}.lines.txt`].find(existsSync) ?? null

export default check<FileFacts>(
  { id: "words", text: "every word a cut's lines say is heard whole in its export, none faded under a crossfade", over: "file", at: ["render", "publish", "done"], needs: ["words", "levels"] },
  async (f) => {
    if (!f.made || (f.kind !== "video" && f.kind !== "audio")) return
    const lines = linesOf(f.abs)
    const script = lines && readFileSync(lines, "utf8").trim()
    const cut = f.contract?.kind === "cut"
    let expected: Word[] = []
    let heard: Word[]
    try {
      if (!script) expected = await placedWords(f, cut)
      heard = await f.words()
    } catch (e) {
      if (!(e instanceof Unmet) || !(script || expected.length || cut)) throw e
      return found({ level:"error", says:`Cannot verify the exported dialogue. ${e.message}` })
    }
    const edges = editTimes(f.manifest)
    const text = (ws: Word[]) => ws.map(w => w.text.trim()).join(" ")
    if (cut) f.dialogue = { source: script ? "lines" : "timeline", expected: script || text(expected), heard: text(heard), edges }
    if (!heard.length) {
      if (script || expected.length) found({ level:"error", says:"The edit expects speech but the export has no transcribed words. Check the mix and transcribe the finished file again." })
      return
    }
    if (cut && !expected.length && !script && heard.some(w => norm(w.text)))
      return found({level:"error", says:"The export contains words with no independent script or selected dialogue to compare. Restore the voice sources or supply the intended lines beside the export."})
    const out = script ? compare(script, heard) : compareTimeline(expected, heard, edges)
    if (script) for (const x of out) {
      if (x.kind !== "extra" || x.at === null) continue
      const w = heard.find(w => w.start === x.at)
      if (w && w.end-w.start <= .2 && edges.some(t => t > 0 && Math.abs(w.start-t) <= JITTER)) x.level = "error"
    }
    for (const issue of compressedPhrases(heard, edges)) {
      if (!out.some(x => x.level === "error" && x.at === issue.at)) out.push(issue)
    }
    out.push(...fades(f.levels().db, heard, f.seconds ?? heard[heard.length - 1].end))
    for (const x of out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) found({ level: x.level, says: x.says, seconds: x.at ?? undefined })
  },
)
