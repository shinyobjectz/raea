// The sound pack (docs/goal.feature MK37; raea cloud's sound check of 11-29): what a cut's sound gets wrong that a listener
// hears at once, measured from the edit itself (its render manifest) against each source take's own words and level, so
// it can't be passed by editing what the cut is "meant" to say (Shane on client D: "a lot of it is audio cuts, fading out
// words, putting in audio that is too low to hear but whisper picks up ... i dont really hear any sound effects").
//
//   edit points: each voice clip's in and out against its take's words and level every 10 ms. A clip that starts or ends
//     inside a word, or on sound (a word's tail, its first consonant), is an error, with the nearest gap to move it to;
//     so is one that ends mid-line, its speaker running straight on (sound.ts midLine) or opens on a sentence's tail
//     (opensOnTail), one whose edge has no pause and
//     plays a fragment of another sentence or a filler beside it, and a filler that plays in it (sound.ts fillers).
//   levels: each voice clip's speech level (its take's, plus its gainDb) against the cut's other lines: 6 dB or more
//     apart is an error (a line too quiet to hear that a transcriber still hears), 4 dB a warning; the gainDb that
//     evens it is said.
//   effects and music: an effect 10 dB or more under the voice is an error (no one hears it); music more than 26 dB
//     under the voice, or within 6 dB of it, a warning.
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { balance, sharpCues, busOf, editPoints, fillers, type Finding, type Heard, joined, lineLevel, midLine, NEAR, opensOnTail, secs, WORD_MAX } from "../sound.ts"
import { audibleGap } from "../../../video/src/airgaps.ts"
import { pct } from "../../../video/src/heard.ts"
import { checkPremix } from "../premix.ts"
import { withUse } from "./clean.ts"

export * from "../sound.ts"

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
  const clips = joined(m.sounds?.clips ?? [], fps)
  const voices = clips.filter((c) => busOf(c) === "voice")
  for (const c of clips) {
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
      if (voices.length === 1 && file && !/\.(mp4|mov|mkv|webm|avi)$/i.test(file))
        out.push(...await checkPremix(f, c, fps, words, l))
      // Review the removed interval itself. An editor can split the footage
      // manually, bypassing take() and its measured protections.
      const previous = voices[voices.indexOf(c)-1]
      if (previous?.src === c.src && Math.abs(previous.to-c.from) <= 1) {
        const start = previous.at + (previous.to-previous.from)/fps
        const gap = c.at-start
        if (gap > 0.16 && gap < 4 && !words.some(w => (w.start+w.end)/2 >= start && (w.start+w.end)/2 < c.at)) {
          const removed = f.levels(start, c.at+NEAR, file)
          if (audibleGap(removed.db, lineLevel(l, c.at, c.at+dur, words), start, c.at, removed.start))
            out.push({ level:"error", kind:"fragment", at:c.from/fps, says:"This jump removes untranscribed sound between quiet edges. Preserve the full source response or trim only measured silence." })
        }
      }
      // a cut word's finding ends in the span to use for its clip (clean.ts)
      out.push(...withUse(editPoints(c, fps, words, l), c, fps, words, (a, b) => f.levels(a, b, file), editPoints))
      for (const x of [midLine(c, fps, words, voices[voices.indexOf(c) + 1]), opensOnTail(c, fps, words, voices[voices.indexOf(c) - 1])]) if (x) out.push(x)
      out.push(...fillers(c, fps, words))
      // a line is a clip a word is said in: one with none, or only a transcriber's broken timing (a "word" 90 s long,
      // 12-05 run 12), is a pause or a reaction, never "a line 51 dB under the others"
      const said = words.filter((w) => w.end - w.start <= WORD_MAX && w.end > c.at && w.start < c.at + dur)
      if (said.length) heard.push({ clip: c, kind, level: lineLevel(l, c.at, c.at + dur, said) + (c.gainDb ?? 0) })
    } else {
      const l = f.levels(c.at, c.at + dur, file)
      out.push(...sharpCues(c, fps, kind, l))
      const signal = l.db.filter(x => x + (c.gainDb ?? 0) > -70)
      if (!signal.length) {
        out.push({level:"error", kind:"manifest", at:c.from/fps, says:`No audible ${kind} in ${path.basename(c.src)} at ${secs(c.from/fps)}. Check the file, source offset and gain.`})
        continue
      }
      const level = kind === "sfx" ? pct(l.db, 0.98) : pct(signal, 0.5)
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
