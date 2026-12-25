// The sound pack's rules (packs/sound.ts), with nothing of the check's own imported, so `raea cut` holds its clips to
// them (points.ts checked) without loading the check.
import { audibleGap } from "../../video/src/airgaps.ts"
import path from "node:path"
import type { Clip } from "./facts.ts"
import type { Levels, Word } from "./media.ts"
import { cutLine, ENDS, interrupted, isFiller, JITTER, pct, SPOKEN_WORD_MAX as WORD_MAX, tailOpen } from "../../video/src/heard.ts"


/** Bump when the rules change so cached points and rendered checks agree. */
export const TAKE_CHECK_VERSION = 9

/** a voice clip's speech level is its take's loud 10 ms frames (the 90th percentile) inside the clip */
const SPEECH_Q = 0.9
/** at a cut point, sound this close to the speech level (dB) is speech still going: a word's tail or first consonant */
const ON_SOUND = 10
/** a gap to cut in: 40 ms at least this far under the speech level (dB), or, in a noisy take (a street), within
 *  GAP_FLOOR of its own quietest sound, but never closer than GAP_LEAST to the speech */
const GAP = 18
const GAP_FLOOR = 6
const GAP_LEAST = 8
/** a take's floor: its quietest 10 ms frames (the 10th percentile) around the clip */
const FLOOR_Q = 0.1
/** how far either side of a cut point a gap is looked for (s) */
export const NEAR = 0.4
/** sound this close to a word (s) at a cut is the word's, cut; further off it's another sound */
const WORD_NEAR = 0.6
/** a quiet this long (s) between a word and a cut means the word is whole: the sound at the cut is another one */
const APART = 0.03
/** lines this far apart (dB) are an error, a warning */
const LEVEL_ERROR = 6
const LEVEL_WARN = 4
/** A very quiet cue may be intentional. Never prescribe a boost from its peak alone. */
const SFX_UNDER = 20
/** music: further under than this isn't heard, closer than this fights the words */
const MUSIC_LOST = 26
const MUSIC_FIGHTS = 10

export type Finding = { level: "error" | "warn"; kind: "edit-in-word" | "edit-on-sound" | "fragment" | "filler" | "mid-line" | "level" | "effect-unheard" | "harsh" | "masking" | "music" | "manifest"; at: number | null; says: string; fix?: string }

const MUSIC = /music|bed|score/i
const SFX = /sfx|fx|effect|foley|sting/i
/** a sound with no bus, as raea's default mix routes it (engine/systems/mix default_bus, 11-30): footage and voice files are the
 *  talking, effects stay effects, any other audio file is the music, ducked DEFAULT_DUCK under the talking */
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|mxf)$/i
const VOICE_NAME = /voice|narrat|dialog|speech|_vo|vo_|-vo|vo-|interview/i
const SFX_NAME = /sfx|foley|whoosh|swoosh|sting|riser|impact|click|_fx|fx_/i
export const busOf = (c: Clip): "voice" | "music" | "sfx" => {
  if (c.bus) return MUSIC.test(c.bus) ? "music" : SFX.test(c.bus) ? "sfx" : "voice"
  const name = path.basename(c.src)
  if (VIDEO_EXT.test(name) || VOICE_NAME.test(name)) return "voice"
  if (SFX_NAME.test(name) || SFX.test(name)) return "sfx"
  return "music"
}
/** how far raea's default mix ducks a music file with no bus under the talking (dB, engine/systems/mix DEFAULT_DUCK_DB) */
const DEFAULT_DUCK = -6

const at = (l: Levels, t: number) => l.db[Math.round((t - l.start) * 100)] ?? -100
/** the take's 10 ms frames in [a, b], and the loudest of them */
const frames = (l: Levels, a: number, b: number) => Array.from({ length: Math.max(0, Math.floor((b - a) * 100 + 1e-7) + 1) }, (_, i) => at(l, a + i * 0.01))
const peak = (l: Levels, a: number, b: number) => frames(l, a, b).reduce((m, d) => Math.max(m, d), -100)
export const secs = (t: number) => `${t.toFixed(2)} s`

/** the speech level of a clip's stretch of its take: its loud frames, inside its words when it has any */
function speechLevel(l: Levels, a: number, b: number, words: Word[]): number {
  const inWords = words.filter((w) => w.end > a && w.start < b)
  const frames: number[] = []
  for (let t = a; t < b; t += 0.01) if (!inWords.length || inWords.some((w) => t >= w.start && t <= w.end)) frames.push(at(l, t))
  return pct(frames, SPEECH_Q)
}

/** a line's level: its speech level inside its words, or over the whole clip where that's louder. A transcript's words
 *  can sit in the pause beside the speech (12-05, run 28: client E's "Santa gift you've ever gotten?" timed 0.8 s late,
 *  in the silence after it was said, read -28 dB where the speech ran at -10, and a line the mix had evened was called
 *  "19 dB under the cut's other lines"); a clip that's mostly pause around a short word keeps its word's level. */
export function lineLevel(l: Levels, a: number, b: number, words: Word[]): number {
  return Math.max(speechLevel(l, a, b, words), speechLevel(l, a, b, []))
}

/** the nearest time to `t` (within NEAR, never past `limit` on the clip's inside) that is a gap: 40 ms around it at
 *  least GAP dB under the speech level and inside no word */
/** the level under which a take is quiet enough to cut in: GAP under the speech, or near the take's own floor */
export const quietUnder = (l: Levels, ref: number) => Math.min(ref - GAP_LEAST, Math.max(ref - GAP, pct(l.db, FLOOR_Q) + GAP_FLOOR))

/** Keep a little air on both sides of a sustained high-frequency consonant.
 * Require 30 ms above the local noise floor so a click or steady hiss does not block an edit. */
function consonant(l: Levels, t: number, words: Word[]): boolean {
  if (!l.highDb) return false
  const i = Math.round((t - l.start) * 100)
  // A stop can go quiet before it releases into a sibilant. Look past the
  // closure at a word end, never into the next transcribed onset.
  const release = words.find(w => t >= w.end - JITTER && t <= w.end + 0.14)
  const onset = release && words.find(w => w !== release && w.start >= t - JITTER)?.start
  const stop = release ? Math.min(release.end + .20, onset ?? Infinity) : t
  const ahead = Math.max(8, Math.round((stop-t)*100))
  let run = 0, floor: number | undefined
  for (let k = Math.max(0, i - 8); k < Math.min(l.db.length, i + ahead); k++) {
    if (l.highDb[k] < Math.max(-70, l.db[k] - 6)) { run = 0; continue }
    floor ??= pct(l.highDb.slice(Math.max(0, i - 50), i + 50), FLOOR_Q) + GAP_FLOOR
    if ((run = l.highDb[k] > floor ? run + 1 : 0) >= 3) return true
  }
  return false
}

export function nearestGap(l: Levels, t: number, ref: number, words: Word[], inside: 1 | -1, limit: number): number | null {
  const under = quietUnder(l, ref)
  const quiet = (c: number) => (inside === 1 ? c <= limit : c >= limit) && peak(l, c - 0.02, c + 0.02) <= under && !consonant(l, c, words) && !words.some((w) => c > w.start - 0.01 && c < w.end + 0.01)
  for (let d = 0; d <= NEAR + 1e-9; d += 0.01) {
    for (const s of d ? [-1, 1] : [1]) {
      const c = t + s * d
      if (!quiet(c)) continue
      // the middle of the gap it's in (a cut at a gap's edge takes a breath or a consonant with it), kept near t
      let a = c
      let b = c
      while (a - 0.01 >= t - NEAR && quiet(a - 0.01)) a -= 0.01
      while (b + 0.01 <= t + NEAR && quiet(b + 0.01)) b += 0.01
      return Math.round(((a + b) / 2) * 100) / 100
    }
  }
  return null
}

/** whether the take falls quiet (under `under`) for the required duration between a and b */
function quietBetween(l: Levels, a: number, b: number, under: number, duration = APART): boolean {
  let run = 0
  for (const d of frames(l, a, b)) if ((run = d <= under ? run + 0.01 : 0) >= duration - 1e-9) return true
  return false
}

/** whether any 10 ms of the take between a and b is quiet (under `under`) */
const dipsBetween = (l: Levels, a: number, b: number, under: number) => frames(l, a, b).some((d) => d <= under)

export { WORD_MAX }

/** how close (s) a cut is to a boundary between two words that run together to count as on it (word timings are good
 *  to about 30 ms) */
const SEAM = 0.03
/** whether t is inside a word (by more than 10 ms) */
const inWord = (words: Word[], t: number) => words.some((w) => w.start + 0.01 < t && w.end - 0.01 > t)

/** boundaries between words with no pause (under 80 ms) between them, inside no word: where two voices overlap, the
 *  middle of two words is inside both (12-06, round 42's client B: "Okay." 28.20-28.86 s over "Come" 27.98-28.60 s, and
 *  the check offered 28.42 s as a boundary, so the cut moved there still cut "Come") */
export function seams(words: Word[]): { at: number; before: string; after: string }[] {
  const out: { at: number; before: string; after: string }[] = []
  const ws = [...words].sort((p, q) => p.start - q.start)
  for (let i = 1; i < ws.length; i++) {
    const a = ws[i - 1]
    const b = ws[i]
    const at = Math.round(((a.end + b.start) / 2) * 1000) / 1000
    // two words timed over each other by no more than the timings' own error are one voice's words in a row: they
    // don't hide their own boundary (12-07, round 44's client D: "lady." to 40.10 s and "Hello." from 40.08 s, an out point
    // at 40.10 called "Hello." cut in two where two voices overlap, and the cut left as it was)
    const others = a.end - b.start <= JITTER ? ws.filter((w) => w !== a && w !== b) : ws
    if (b.start - a.end < 0.08 && !inWord(others, at)) out.push({ at, before: a.text, after: b.text })
  }
  return out
}

/** the places no word covers between two words: each a gap's middle, with the words either side */
export function clear(words: Word[]): { at: number; before: string; after: string }[] {
  const ws = [...words].sort((p, q) => p.start - q.start)
  const out: { at: number; before: string; after: string }[] = []
  let end = -Infinity
  let last = ""
  for (const w of ws) {
    if (w.start > end && end > -Infinity) out.push({ at: Math.round(((end + w.start) / 2) * 1000) / 1000, before: last, after: w.text })
    if (w.end > end) {
      end = w.end
      last = w.text
    }
  }
  return out
}

/** how far (s) the check looks for a place no one speaks when the speech overlaps at the cut */
const CLEAR_FAR = 3

/** a manifest's clips with every seam that isn't an edit joined: a take that plays straight on across two clips (the
 *  same source and level, touching in the cut and in the take, no fade between) is one clip, so its seam is never read
 *  as an edit point. A composition splits a clip that way when it reframes or restyles a shot mid-clip */
export function joined(clips: Clip[], fps: number): Clip[] {
  const out: Clip[] = []
  const frame = 1.5 / fps
  for (const c of [...clips].sort((p, q) => p.from - q.from)) {
    const prev = out.findLast((p) => p.src === c.src && Math.abs(p.to - c.from) <= 1)
    if (prev && (prev.gainDb ?? 0) === (c.gainDb ?? 0) && prev.bus === c.bus && !prev.fadeOut && !c.fadeIn && Math.abs(prev.at + (prev.to - prev.from) / fps - c.at) <= frame) Object.assign(prev, { to: c.to, fadeOut: c.fadeOut })
    else out.push({ ...c })
  }
  return out
}

/** A voice clip that ends while its speaker runs straight on (12-14, Shane on a street round: "just a rough cut"; its
 *  cut ended on "it's a hassle, so this is" with "great" said 0.1 s later): heard.ts cutLine, the rule take() lands its
 *  edges by. A cut that comes back to the same take within a few seconds tightened the line (a pause or a filler cut
 *  out), so it's no finding */
export function midLine(c: Clip, fps: number, words: Word[], next: Clip | undefined): Finding | null {
  const end = c.at + (c.to - c.from) / fps
  const cut = cutLine(words, c.at, end)
  if (!cut || (next && next.src === c.src && next.at >= end - 0.05 && next.at - end < 4)) return null
  const { last, after } = cut
  return {
    level: "error",
    kind: "mid-line",
    at: c.to / fps,
    says: `a line is cut off at ${secs(c.to / fps)}: "${last.text.trim()}" ends no sentence, and ${path.basename(c.src)} runs straight on with "${after.text.trim()}" ${(after.start - last.end).toFixed(2)} s later. End the clip where the line ends (its last word as take()'s \`to\`), or a line earlier`,
  }
}

/** A voice clip that opens on the tail of a sentence begun before it (B145: "the same membership. | day. | Amazing.", the
 *  host's "the same day." cut to "day."): heard.ts tailOpen, the rule take() lands its edges by, and the cut not just
 *  back from the same take */
export function opensOnTail(c: Clip, fps: number, words: Word[], prev: Clip | undefined): Finding | null {
  const end = c.at + (c.to - c.from) / fps
  // A clipped false start followed by a single unfinished syllable is not
  // a usable opening. Short complete replies ("Yes!") are legitimate.
  if (!prev && end-c.at < NEAR) {
    const inside = words.filter(w => w.start >= c.at && w.start < end)
    const before = words.filter(w => w.end <= c.at).sort((a,b)=>b.end-a.end)[0]
    if (inside.length === 1 && before && interrupted(before.text) && !ENDS.test(inside[0].text.trim()) && c.at-before.end < NEAR)
      return { level:"error", kind:"fragment", at:c.from/fps, says:"The opening isolates an unfinished word after an interrupted line. Start with the complete restart or keep the whole exchange." }
  }
  const t = tailOpen(words, c.at, end)
  const back = prev && prev.src === c.src ? c.at - prev.at - (prev.to - prev.from) / fps : -1
  if (!t || (back > -0.05 && back < 4)) return null
  const tail = t.tail.map((x) => x.text.trim()).join(" ")
  return { level: "error", kind: "fragment", at: c.from / fps, says: `the clip at ${secs(c.from / fps)} opens on “${tail}”, the end of a sentence begun before it (${path.basename(c.src)} ${secs(t.before.start)}: “${t.before.text.trim()} ${tail}”). Start it on a sentence of its own (a line later), or take the whole line` }
}

/** A filler ("uh", "um") that plays in a voice clip, an error (B135): take() cuts one out of a tight clip at a clean
 *  place, so what's left is a clip made by hand or kept loose */
export function fillers(c: Clip, fps: number, words: Word[]): Finding[] {
  const end = c.at + (c.to - c.from) / fps
  return words.filter((w) => isFiller(w.text) && (w.start + w.end) / 2 >= c.at && (w.start + w.end) / 2 < end).map((w) => {
    const at = c.from / fps + Math.max(0, w.start - c.at)
    return { level: "error", kind: "filler", at, says: `“${w.text.trim()}” is heard at ${secs(at)} (${path.basename(c.src)} ${secs(w.start)}): a filler. Choose a clean pause on each side or another complete line. Keep speech intact if there is no safe edit` }
  })
}

/** a voice clip's in and out: inside a word, or on sound */
export function editPoints(c: Clip, fps: number, given: Word[], l: Levels): Finding[] {
  const out: Finding[] = []
  // a transcript of two voices lists their words by speaker, not by time
  const words = [...given].sort((p, q) => p.start - q.start)
  const dur = (c.to - c.from) / fps
  const tin = c.at
  const tout = c.at + dur
  const name = path.basename(c.src)
  if (!l.db.length && words.some(w => w.end > tin && w.start < tout))
    return [{level:"error", kind:"manifest", at:null, says:`Cannot verify speech in ${name} at ${secs(tin)}. Restore the source audio or decode it again before trimming.`}]
  const ref = speechLevel(l, tin, tout, words)
  for (const [edge, t, cutAt, inside] of [["in", tin, c.from / fps, 1], ["out", tout, c.to / fps, -1]] as const) {
    const where = `the ${edge === "in" ? "start" : "end"} of the clip at ${secs(cutAt)} (${name} ${secs(t)})`
    if (consonant(l, t, words) && words.some(w => t >= w.start - NEAR && t <= w.end + NEAR)) {
      out.push({ level: "error", kind: "edit-on-sound", at: cutAt, says: `${where} is too close to a sustained consonant. Keep the complete line or move to a clear pause.` })
      continue
    }
    // speech that runs on with no pause still has its boundaries between words: a cut on one is tight, not a cut word
    // and so are two words the take runs straight on between, whatever gap the transcript times there (12-05, run 39:
    // "Everyone" 16.40-16.88 s and "is" from 16.96, never under -24 dB between them where quiet is -30, and an in point at
    // 16.90 was called "Everyone"'s first sound cut)
    // the two neighbouring words with the cut between them (none when it's inside a word)
    const ni = words.findIndex((w) => w.start >= t - 1e-9)
    const next = ni > 0 ? words[ni] : undefined
    const prev = next && words[ni - 1].end <= t + 1e-9 ? words[ni - 1] : undefined
    // A transcriber can put the restart's first word over the abandoned syllable. A quiet
    // cut just before it still lets that sound through, separate from the line that follows.
    if (edge === "in") {
      const i = words.findIndex(w => w.start >= t - JITTER)
      const stop = words[i - 1], first = words[i], rest = words[i + 1]
      if (stop && first && rest && interrupted(stop.text) && !ENDS.test(first.text.trim())
        && t >= stop.end - JITTER && first.start - t <= NEAR && first.end - first.start <= NEAR
        && rest.start < tout && rest.start - first.end >= NEAR) {
        const quiet = quietUnder(l, ref)
        if (peak(l, Math.max(t, first.start), first.end) > quiet && quietBetween(l, first.end, rest.start, quiet, NEAR / 2)) {
          out.push({level:"error", kind:"fragment", at:cutAt, says:`${where} keeps a detached sound after an interrupted word. Start in the pause before the restart or keep the entire exchange.`})
          continue
        }
      }
    }
    // A late word timestamp can label most of a spoken answer as a gap. The source still contains its onset.
    if (prev && next && next.start - prev.end > NEAR) {
      const band = audibleGap(l.db, ref, prev.end, next.start, l.start)
      if (band && t > band[0] && t < band[1]) {
        out.push({ level: "error", kind: "edit-on-sound", at: cutAt, says: `${where} splits audible material in a transcript gap between “${prev.text}” and “${next.text}”. Keep the full response and move the edit to a measured pause.` })
        continue
      }
    }
    // (where the take dips to quiet at all between them there was a place to cut: 59.53 s in run 39's client D, 30 ms past a
    // dip to -32 dB, on "I" at -9, stays a cut word)
    // A turn in one speaker's transcript can sit inside another speaker's word.
    // Never let the adjacent pair hide a word crossing the actual edit.
    const crossing = words.some(w => w !== prev && w !== next && w.start + SEAM < t && w.end - SEAM > t && w.end - w.start <= WORD_MAX)
    const runOn = prev && next && next.start - prev.end <= NEAR && !dipsBetween(l, prev.end, next.start, quietUnder(l, ref)) ? { at: t, before: prev.text, after: next.text } : undefined
    const seam = crossing ? undefined : seams(words).find((x) => Math.abs(x.at - t) <= SEAM) ?? runOn
    // A quieter guest may never reach the host's speech threshold. At a
    // transcribed boundary require a real pause if sound stands above the
    // local background on BOTH sides. Keep intentional tight mid-line seams.
    if ((!seam || ENDS.test(seam.before.trim())) && words.some(w => Math.min(Math.abs(w.start-t),Math.abs(w.end-t)) <= JITTER)) {
      const local = Math.max(-70, pct(frames(l,Math.max(l.start,t-.7),Math.min(t+.7,l.start+(l.db.length-1)/100)),FLOOR_Q) + GAP_LEAST)
      if (peak(l,edge === "in" ? t : t-.01,edge === "in" ? t+.01 : t) < ref - ON_SOUND &&
          pct(frames(l,t-.09,t-.01),.65) > local && pct(frames(l,t,t+.08),.65) > local &&
          !quietBetween(l,t-JITTER,t+JITTER,local,JITTER)) {
        out.push({level:"error",kind:"edit-on-sound",at:cutAt,says:`${where} splits sustained audio on both sides of a word boundary. Check the quieter speaker and keep the full reply through a measured pause.`})
        continue
      }
    }
    if (seam) {
      const here = edge === "in" ? peak(l, t, t + 0.01) : peak(l, t - 0.01, t)
      // A softer syllable across a sentence break can fall below the loudest voice's threshold.
      const tail = ENDS.test(seam.before.trim()) && here > pct(l.db, FLOOR_Q) + GAP_FLOOR
        && !dipsBetween(l, t - SEAM, t + SEAM, quietUnder(l, ref))
      if ((ref > -85 && here >= ref - ON_SOUND) || tail) {
        // the word outside the clip belongs to another sentence (the word before the seam ends one) or is a filler: what's
        // heard of it is a stray fragment, not a tight join of one line (B136: a tagline started on the tail of "today.")
        const outside = edge === "in" ? seam.before : seam.after
        if (ENDS.test(seam.before.trim()) || isFiller(outside))
          out.push({ level: "error", kind: "fragment", at: cutAt, says: `${where} is between “${seam.before}” and “${seam.after}” with no pause, so a fragment of “${outside}” (${isFiller(outside) ? "a filler" : edge === "in" ? "the sentence before" : "the next sentence"}) is heard as the clip ${edge === "in" ? "starts" : "ends"}. ${edge === "in" ? "Start" : "End"} it at a pause (a word ${edge === "in" ? "later" : "earlier"}, or another line), or lay the ${edge === "in" ? "clip before's sound a beat over it (an L cut)" : "next clip's sound in a beat early (a J cut)"} so it isn't heard` })
        else out.push({ level: "warn", kind: "edit-on-sound", at: cutAt, says: `${where} is between “${seam.before}” and “${seam.after}” with no pause: a tight cut. Look at it on the waveform, or move it to a pause if one is near` })
      }
      continue
    }
    // a "word" longer than WORD_MAX is a transcriber's timing gone wrong, not a word (12-04, client E run 5: "secret"
    // timed 143.28-166.96 s, and a cut 15 s into it was called a word cut in two): the sound there is read instead
    const word = words.find((w) => w.start + 0.02 < t && w.end - 0.02 > t && w.end - w.start <= WORD_MAX)
    const gap = nearestGap(l, t, ref, words, inside, inside === 1 ? tout - 0.1 : tin + 0.1)
    const ms = (x: number) => `${x >= t ? "+" : ""}${Math.round((x - t) * 1000)} ms`
    const bound = gap === null ? seams(words).filter((x) => Math.abs(x.at - t) <= NEAR && (inside === 1 ? x.at < tout - 0.1 : x.at > tin + 0.1)).sort((p, q) => Math.abs(p.at - t) - Math.abs(q.at - t))[0] : undefined
    // overlapping voices: no boundary near the cut is inside no word, so the nearest place no one speaks, further off
    const free = clear(words)
      .filter((x) => Math.abs(x.at - t) <= CLEAR_FAR && (inside === 1 ? x.at < tout - 0.1 : x.at > tin + 0.1))
      .sort((p, q) => Math.abs(p.at - t) - Math.abs(q.at - t))[0]
    const over = words.some((w) => w.start < t && w.end > t && words.some((v) => v !== w && v.start < w.end && v.end > w.start))
    const why = over ? `two voices overlap here, so there's no pause or word boundary within ${NEAR * 1000} ms` : `no pause or word boundary within ${NEAR * 1000} ms`
    const nowhere = free
      ? `${why}; the nearest place no one speaks is ${secs(free.at)} in ${name} (${ms(free.at)}, between “${free.before}” and “${free.after}”): cut there, or take another line`
      : `${why}: cut at another pause, or take another line`
    const move = gap !== null ? `move it to ${secs(gap)} in ${name} (${ms(gap)}), the gap ${edge === "in" ? "before" : "after"} the words` : bound ? `there's no pause within ${NEAR * 1000} ms; the nearest boundary between words is ${secs(bound.at)} in ${name} (${ms(bound.at)}, between “${bound.before}” and “${bound.after}”): cut there, or at another pause` : nowhere
    if (word) {
      // a new point is tested in seconds, not by the next render (12-07: round 46's client D agent moved four cut words to new
      // ones over three render passes of about 4 minutes each)
      const take = path.isAbsolute(c.src) ? name : c.src
      out.push({ level: "error", kind: "edit-in-word", at: cutAt, says: `${where} cuts “${word.text}” (${secs(word.start)}–${secs(word.end)}) in two: ${move}`, fix: `test each new in and out before rendering again: raea check ${take} IN-OUT (seconds in the take, like ${tin.toFixed(2)}-${tout.toFixed(2)}; about 2 s, no render)` })
      continue
    }
    // the 10 ms just inside the cut: a word's onset a frame or two after an in point is a tight cut, not a cut one
    const here = edge === "in" ? peak(l, t, t + 0.01) : peak(l, t - 0.01, t)
    if (here >= Math.max(ref - ON_SOUND, pct(l.db, FLOOR_Q) + GAP_FLOOR + 2)) {
      const near = words.reduce<Word | null>((b, w) => (Math.min(Math.abs(w.start - t), Math.abs(w.end - t)) < (b ? Math.min(Math.abs(b.start - t), Math.abs(b.end - t)) : 9) ? w : b), null)
      // sound with no word near it isn't a word cut (12-05, run 12: a cut "5397 ms from" the nearest word was an
      // error): a laugh, a noise, or speech the transcript missed, for the ear: a warning
      const off = near ? Math.min(Math.abs(near.start - t), Math.abs(near.end - t)) : Infinity
      const under = `${where} lands on sound ${Math.max(0, ref - here).toFixed(0)} dB under the speech`
      const Move = `${move[0].toUpperCase()}${move.slice(1)}`
      // the word is whole when the take falls quiet between it and the cut, on either side of the cut (12-05, client D run 38:
      // "$149." ended at 8.30 s, the street fell to its floor for 50 ms, and an out point at 8.37 s, 20 ms into a sound the
      // transcript missed, was called the word's tail cut; run 39: "it." ended at 22.94 s, quiet to 23.01, and an in point
      // at 23.03 on the next sound was called "it."'s first sound cut): what's cut is another sound, for the ear
      const inClip = near && (edge === "out" ? near.end <= t : near.start >= t)
      const beyond = near && (edge === "out" ? near.start >= t : near.end <= t)
      const span: [number, number] | null = !near ? null : inClip ? (edge === "out" ? [near.end, t] : [t, near.start]) : beyond ? (edge === "out" ? [t, near.start] : [near.end, t]) : null
      if (near && span && quietBetween(l, span[0], span[1], quietUnder(l, ref))) {
        out.push({ level: "warn", kind: "edit-on-sound", at: cutAt, says: `${under}, with a pause between it and “${near.text}”: the word is whole, and what's cut is a breath, a noise or a word the transcript missed. ${Move}` })
        continue
      }
      // a word beyond the cut that runs into it: a sliver of it is heard in the clip
      const what = near && beyond ? `a sliver of “${near.text}” is heard as the clip ${edge === "in" ? "starts" : "ends"}` : `the word's ${edge === "in" ? "first sound" : "tail"} is cut`
      out.push({ level: off <= WORD_NEAR ? "error" : "warn", kind: "edit-on-sound", at: cutAt, says: `${under}${near ? `, ${Math.round(off * 1000)} ms from “${near.text}”` : ""}: ${what}. ${Move}` })
    }
  }
  return out
}

/** The music median misses short, bright claps. Look for separate high-band
 * attacks well above the local background. Never run this on the speaker. */
export function sharpCues(c:Clip, fps:number, kind:"music"|"sfx", l:Levels): Finding[] {
  const high = l.highDb
  if (!high?.length) return []
  const hits:number[] = []
  for (let i=0; i<high.length; i++) {
    if (high[i]+(c.gainDb ?? 0) < -45 || high[i]<l.db[i]-18) continue
    const start = l.start + i/100 - c.at
    if (start < 0 || start >= (c.to-c.from)/fps) continue
    const floor = pct(high.slice(Math.max(0,i-18),i+19),.35)
    if (high[i]-floor < 15) continue
    hits.push(start)
    i+=18
  }
  if (hits.length < (kind==="music" && (c.to-c.from)>=fps ? 3 : 1)) return []
  const at=c.from/fps+hits[0]
  return [{level:"warn",kind:"harsh",at,says:`${path.basename(c.src)} has ${hits.length} bright ${hits.length===1 ? "attack" : "attacks"} starting at ${secs(at)}. Audition the final mix there. Soften the percussion or replace the cue if it distracts from the action or voice.`}]
}

export type Heard = { clip: Clip; kind: "voice" | "music" | "sfx"; level: number }

/** each voice line against the cut's others; effects and music against the voice */
export function balance(heard: Heard[], fps: number): Finding[] {
  const out: Finding[] = []
  const voice = heard.filter((h) => h.kind === "voice" && (h.clip.to - h.clip.from) / fps >= 0.4)
  if (!voice.length) return out
  const mid = pct(voice.map((h) => h.level), 0.5)
  for (const h of voice) {
    const d = h.level - mid
    if (Math.abs(d) < LEVEL_WARN) continue
    const g = (h.clip.gainDb ?? 0) - d
    out.push({ level: Math.abs(d) >= LEVEL_ERROR ? "error" : "warn", kind: "level", at: h.clip.from / fps, says: `the line at ${secs(h.clip.from / fps)} (${path.basename(h.clip.src)} ${secs(h.clip.at)}) is ${Math.abs(d).toFixed(0)} dB ${d < 0 ? "under" : "over"} the cut's other lines${d < 0 ? ": too quiet to hear, though a transcriber still hears it" : ""}. Set its gainDb to ${g.toFixed(1)} (now ${(h.clip.gainDb ?? 0).toFixed(1)})` })
  }
  const under = (h: Heard) => voice.filter(v => v.clip.from < h.clip.to && h.clip.from < v.clip.to)
  for (const h of heard.filter((x) => x.kind === "sfx")) {
    const speaking = under(h)
    const d = h.level - mid
    const over = h.level - Math.min(...speaking.map(v => v.level))
    if (over >= -3)
      out.push({ level:"error", kind:"masking", at:h.clip.from / fps, says:`The effect at ${secs(h.clip.from / fps)} (${path.basename(h.clip.src)}) competes with the dialogue. Lower it by ${Math.ceil(over+9)} dB or move it into a pause.` })
    else if (d <= -SFX_UNDER)
      out.push({ level:"warn", kind:"effect-unheard", at:h.clip.from / fps, says:`The effect at ${secs(h.clip.from/fps)} peaks ${(-d).toFixed(0)} dB under the voice. Compare with and without it. Omit it if the picture reads as well without it.` })
  }
  for (const h of heard.filter((x) => x.kind === "music")) {
    // a music file on no bus is ducked under the talking by the default mix, so it's heard that much lower
    const speaking = under(h)
    if (!speaking.length) continue
    const d = h.level - pct(speaking.map(v => v.level), 0.5) + (h.clip.bus ? 0 : DEFAULT_DUCK)
    // Unlabelled short location sounds share the default music bus.
    // A quiet lid click is not a buried music bed.
    if (d < -MUSIC_LOST && !h.clip.bus && h.clip.to-h.clip.from < fps) continue
    if (d < -MUSIC_LOST) out.push({ level: "warn", kind: "music", at: h.clip.from / fps, says: `the music (${path.basename(h.clip.src)}) sits ${(-d).toFixed(0)} dB under the voice: it's barely there. A bed under speech sits 12 to 20 dB under: gainDb about ${((h.clip.gainDb ?? 0) - d - 16).toFixed(1)}` })
    else if (d > -MUSIC_FIGHTS) out.push({ level: d >= 0 ? "error" : "warn", kind: "music", at: h.clip.from / fps, says: `the music (${path.basename(h.clip.src)}) is within ${MUSIC_FIGHTS} dB of the voice: it fights the words. gainDb about ${((h.clip.gainDb ?? 0) - d - 16).toFixed(1)}` })
  }
  return out
}

/** the take a manifest names, on this computer: its own path, or the part after a farm job's work/ under the project */
