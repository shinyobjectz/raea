// The sound pack (docs/goal.feature MK37; the box's sound check of 11-29): what a cut's sound gets wrong that a listener
// hears at once, measured from the edit itself (its render manifest) against each source take's own words and level, so
// it can't be passed by editing what the cut is "meant" to say (Shane on client D: "a lot of it is audio cuts, fading out
// words, putting in audio that is too low to hear but whisper picks up ... i dont really hear any sound effects").
//
//   edit points: each voice clip's in and out against its take's words and level every 10 ms. A clip that starts or ends
//     inside a word, or on sound (a word's tail, its first consonant), is an error, with the nearest gap to move it to.
//   levels: each voice clip's speech level (its take's, plus its gainDb) against the cut's other lines: 6 dB or more
//     apart is an error (a line too quiet to hear that a transcriber still hears), 4 dB a warning; the gainDb that
//     evens it is said.
//   effects and music: an effect 10 dB or more under the voice is an error (no one hears it); music more than 26 dB
//     under the voice, or within 6 dB of it, a warning.
import path from "node:path"
import { check, found } from "raea/check"
import type { Clip, FileFacts } from "../facts.ts"
import type { Levels, Word } from "../media.ts"
import { withUse } from "./clean.ts"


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
const NEAR = 0.4
/** sound this close to a word (s) at a cut is the word's, cut; further off it's another sound */
const WORD_NEAR = 0.6
/** a quiet this long (s) between a word and a cut means the word is whole: the sound at the cut is another one */
const APART = 0.03
/** lines this far apart (dB) are an error, a warning */
const LEVEL_ERROR = 6
const LEVEL_WARN = 4
/** an effect this far under the voice (dB) isn't heard */
const SFX_UNDER = 10
/** music: further under than this isn't heard, closer than this fights the words */
const MUSIC_LOST = 26
const MUSIC_FIGHTS = 10

export type Finding = { level: "error" | "warn"; kind: "edit-in-word" | "edit-on-sound" | "level" | "effect-unheard" | "music" | "manifest"; at: number | null; says: string; fix?: string }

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
export const DEFAULT_DUCK = -6

const pct = (xs: number[], q: number) => {
  if (!xs.length) return -100
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}
const at = (l: Levels, t: number) => l.db[Math.round((t - l.start) * 100)] ?? -100
/** the loudest 10 ms frame in [a, b] */
const peak = (l: Levels, a: number, b: number) => {
  let m = -100
  for (let t = a; t <= b + 1e-9; t += 0.01) m = Math.max(m, at(l, t))
  return m
}
const secs = (t: number) => `${t.toFixed(2)} s`

/** the speech level of a clip's stretch of its take: its loud frames, inside its words when it has any */
export function speechLevel(l: Levels, a: number, b: number, words: Word[]): number {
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

export function nearestGap(l: Levels, t: number, ref: number, words: Word[], inside: 1 | -1, limit: number): number | null {
  const under = quietUnder(l, ref)
  const quiet = (c: number) => (inside === 1 ? c <= limit : c >= limit) && peak(l, c - 0.02, c + 0.02) <= under && !words.some((w) => c > w.start - 0.01 && c < w.end + 0.01)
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

/** whether the take falls quiet (under `under`) for APART in a row between a and b */
export function quietBetween(l: Levels, a: number, b: number, under: number): boolean {
  let run = 0
  for (let t = a; t <= b + 1e-9; t += 0.01) {
    run = at(l, t) <= under ? run + 0.01 : 0
    if (run >= APART - 1e-9) return true
  }
  return false
}

/** whether any 10 ms of the take between a and b is quiet (under `under`) */
export function dipsBetween(l: Levels, a: number, b: number, under: number): boolean {
  for (let t = a; t <= b + 1e-9; t += 0.01) if (at(l, t) <= under) return true
  return false
}

/** the longest a spoken word runs (s): a drawn-out "sooo" is under it */
export const WORD_MAX = 2.5

/** how close (s) a cut is to a boundary between two words that run together to count as on it (word timings are good
 *  to about 30 ms) */
const SEAM = 0.03
/** how far (s) two words in a row may be timed over each other and still be one voice's, the transcript's error */
const JITTER = 0.04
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
    const on =
      prev &&
      (prev.gainDb ?? 0) === (c.gainDb ?? 0) &&
      prev.bus === c.bus &&
      !prev.fadeOut &&
      !c.fadeIn &&
      Math.abs(prev.at + (prev.to - prev.from) / fps - c.at) <= frame
    if (prev && on) Object.assign(prev, { to: c.to, fadeOut: c.fadeOut })
    else out.push({ ...c })
  }
  return out
}

/** a voice clip's in and out: inside a word, or on sound */
export function editPoints(c: Clip, fps: number, given: Word[], l: Levels): Finding[] {
  const out: Finding[] = []
  // a transcript of two voices lists their words by speaker, not by time
  const words = [...given].sort((p, q) => p.start - q.start)
  const dur = (c.to - c.from) / fps
  const tin = c.at
  const tout = c.at + dur
  const ref = speechLevel(l, tin, tout, words)
  const name = path.basename(c.src)
  for (const [edge, t, cutAt, inside] of [["in", tin, c.from / fps, 1], ["out", tout, c.to / fps, -1]] as const) {
    const where = `the ${edge === "in" ? "start" : "end"} of the clip at ${secs(cutAt)} (${name} ${secs(t)})`
    // speech that runs on with no pause still has its boundaries between words: a cut on one is tight, not a cut word
    // and so are two words the take runs straight on between, whatever gap the transcript times there (12-05, run 39:
    // "Everyone" 16.40-16.88 s and "is" from 16.96, never under -24 dB between them where quiet is -30, and an in point at
    // 16.90 was called "Everyone"'s first sound cut)
    // the two neighbouring words with the cut between them (none when it's inside a word)
    const ni = words.findIndex((w) => w.start >= t - 1e-9)
    const next = ni > 0 ? words[ni] : undefined
    const prev = next && words[ni - 1].end <= t + 1e-9 ? words[ni - 1] : undefined
    // (where the take dips to quiet at all between them there was a place to cut: 59.53 s in run 39's client D, 30 ms past a
    // dip to -32 dB, on "I" at -9, stays a cut word)
    const runOn = prev && next && next.start - prev.end <= NEAR && !dipsBetween(l, prev.end, next.start, quietUnder(l, ref)) ? { at: t, before: prev.text, after: next.text } : undefined
    const seam = seams(words).find((x) => Math.abs(x.at - t) <= SEAM) ?? runOn
    if (seam) {
      const here = edge === "in" ? peak(l, t, t + 0.01) : peak(l, t - 0.01, t)
      if (here >= ref - ON_SOUND)
        out.push({ level: "warn", kind: "edit-on-sound", at: cutAt, says: `${where} is between “${seam.before}” and “${seam.after}” with no pause: a tight cut. Look at it on the waveform, or move it to a pause if one is near` })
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
    const move =
      gap !== null
        ? `move it to ${secs(gap)} in ${name} (${ms(gap)}), the gap ${edge === "in" ? "before" : "after"} the words`
        : bound
          ? `there's no pause within ${NEAR * 1000} ms; the nearest boundary between words is ${secs(bound.at)} in ${name} (${ms(bound.at)}, between “${bound.before}” and “${bound.after}”): cut there, or at another pause`
          : nowhere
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
  for (const h of heard.filter((x) => x.kind === "sfx")) {
    const d = h.level - mid
    if (d <= -SFX_UNDER)
      out.push({ level: "error", kind: "effect-unheard", at: h.clip.from / fps, says: `the effect at ${secs(h.clip.from / fps)} (${path.basename(h.clip.src)}) peaks ${(-d).toFixed(0)} dB under the voice: no one hears it. Set its gainDb to about ${((h.clip.gainDb ?? 0) - d - 4).toFixed(1)} (4 dB under the voice), or cut it` })
  }
  for (const h of heard.filter((x) => x.kind === "music")) {
    // a music file on no bus is ducked under the talking by the default mix, so it's heard that much lower
    const d = h.level - mid + (h.clip.bus ? 0 : DEFAULT_DUCK)
    if (d < -MUSIC_LOST) out.push({ level: "warn", kind: "music", at: h.clip.from / fps, says: `the music (${path.basename(h.clip.src)}) sits ${(-d).toFixed(0)} dB under the voice: it's barely there. A bed under speech sits 12 to 20 dB under: gainDb about ${((h.clip.gainDb ?? 0) - d - 16).toFixed(1)}` })
    else if (d > -MUSIC_FIGHTS) out.push({ level: "warn", kind: "music", at: h.clip.from / fps, says: `the music (${path.basename(h.clip.src)}) is within ${MUSIC_FIGHTS} dB of the voice: it fights the words. gainDb about ${((h.clip.gainDb ?? 0) - d - 16).toFixed(1)}` })
  }
  return out
}

/** the take a manifest names, on this box: its own path, or the part after a farm job's work/ under the project */

/** a cut's sound against its takes: what's wrong, and how many voice clips it has */
export async function soundOf(f: FileFacts): Promise<{ findings: Finding[]; voice: number }> {
  const m = f.manifest
  if (!m) return { findings: [], voice: 0 }
  const fps = m.sounds?.fps ?? m.fps ?? 30
  const out: Finding[] = []
  const length = m.length ?? 0
  // a keys pass (raea render --keys) steps every frame for its sounds and draws none: its keys are every frame, so a
  // pre-check reads a cut's edit and levels in about 40 s, before a farm pass (12-08, round 60)
  const frames = m.frames?.length ?? m.keys?.length ?? 0
  if (length > 1 && frames < length * 0.9)
    out.push({ level: "error", kind: "manifest", at: null, says: `its render manifest holds ${frames} of the cut's ${length} frames, so its edit can't be checked: render the cut again` })
  const heard: Heard[] = []
  let voice = 0
  for (const c of joined(m.sounds?.clips ?? [], fps)) {
    const kind = busOf(c)
    const file = f.take(c.src)
    if (!file) {
      // a voice clip, or one named only by a hash (a farm's cache: its kind can't be told), that can't be found here is
      // an edit point no one checked: an error (12-03: every farm render's takes were "not on this machine" warnings, so
      // words cut off at clips' ends passed)
      const hashed = /(?:^|\/)[0-9a-f]{64}$/.test(c.src)
      out.push(kind === "voice" || hashed ? { level: "error", kind: "manifest", at: c.from / fps, says: `${hashed ? "a take named only by its hash" : c.src} isn't on this machine, so its clip at ${secs(c.from / fps)} has edit points no one checked: render with the project's takes in the project (raea cloud's render names them), then check again` } : { level: "warn", kind: "manifest", at: c.from / fps, says: `${c.src} isn't on this machine: its clip at ${secs(c.from / fps)} isn't checked` })
      continue
    }
    const dur = (c.to - c.from) / fps
    if (kind === "voice") {
      voice++
      const words = await f.takeWords(file)
      const l = f.levels(c.at - NEAR - 0.1, c.at + dur + NEAR + 0.1, file)
      // a cut word's finding ends in the span to use for its clip (clean.ts)
      out.push(...withUse(editPoints(c, fps, words, l), c, fps, words, (a, b) => f.levels(a, b, file), editPoints))
      // a line is a clip a word is said in: one with none, or only a transcriber's broken timing (a "word" 90 s long,
      // 12-05 run 12), is a pause or a reaction, never "a line 51 dB under the others"
      const said = words.filter((w) => w.end - w.start <= WORD_MAX && w.end > c.at && w.start < c.at + dur)
      if (said.length) heard.push({ clip: c, kind, level: lineLevel(l, c.at, c.at + dur, said) + (c.gainDb ?? 0) })
    } else {
      const l = f.levels(c.at, c.at + Math.min(dur, kind === "sfx" ? 2 : 20), file)
      const level = kind === "sfx" ? pct(l.db, 0.98) : pct(l.db.filter((x) => x > -70), 0.5)
      heard.push({ clip: c, kind, level: level + (c.gainDb ?? 0) })
    }
  }
  out.push(...balance(heard, fps))
  return { findings: out.sort((a, b) => (a.at ?? -1) - (b.at ?? -1)), voice }
}

export default check<FileFacts>(
  { id: "sound", text: "edit points in the pauses, every line within 6 dB of the others, every effect heard", over: "file", at: ["render", "publish", "done"], needs: ["words", "levels"] },
  async (f) => {
    if (f.kind !== "video" && f.kind !== "audio") return
    if (!f.made) return
    if (!f.manifest) {
      if (f.moment !== "edit") found({ level: "note", says: `${path.basename(f.path)} has no render manifest beside it (FILE.render.json), so its edit points and levels aren't checked: render it with raea, which writes one` })
      return
    }
    const { findings } = await soundOf(f)
    for (const x of findings) found({ level: x.level, says: x.says, seconds: x.at ?? undefined, ...(x.fix ? { fix: x.fix } : {}) })
  },
)
