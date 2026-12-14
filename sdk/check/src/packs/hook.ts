// The hook and air-gap packs (11-30, Shane), on the export's own words and levels.
//
//   hook: the first seconds have sound and picture working together. client E's Voted cut opened on 1.5 s of whiteboard
//     with nothing said (-27 dB): "a whiteboard people will read as the hook ... that's not a hook, a hook really should
//     have audio and video stimulation". The first word later than LEAD_ERROR into the cut, with nothing loud under the
//     opening either, is an error; later than LEAD_WARN, a warning. Sound alone (a hit, a song's first beat) under a
//     wordless opening is a warning, to be decided, not an error.
//   airgaps: the silences between words. "Measuring and cutting air gaps ... especially in a hook ... for social media
//     content or ads, especially if it is at all trying to look organic." In the hook's first HOOK seconds a gap over
//     HOOK_ERROR is an error and over HOOK_WARN a warning; later, a quiet one over BODY_ERROR is an error and over
//     BODY_WARN a warning (12-14, Shane on a street-interview round that passed with 1.2-3.1 s of dead air in three of
//     its six cuts: "no quality or air gap cuts, it's just a rough cut"). A gap with sound near the speech's level in it
//     (a laugh, a reaction, a hit) is a beat someone chose: a warning at most. The fix is take()'s tight clip (a pause
//     inside a clip) or a clip's edge (a pause at a join), both cutting only between words.
//   joins: where one voice clip meets the next, the room under the words (the quietest sound either side) stepping by
//     JOIN_STEP dB or more is a hard audio jump: a warning, fixed with an L or J cut (the first clip's sound running a
//     beat under the next picture) or a room tone laid under the join.
import { check, found } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { airGaps } from "../../../video/src/airgaps.ts"
import { pct } from "../../../video/src/heard.ts"
import type { Clip } from "../facts.ts"
import { busOf } from "./sound.ts"

/** the first word this late (s): an error with a quiet opening, a warning */
const LEAD_ERROR = 1.0
const LEAD_WARN = 0.5
/** the opening counts as carrying sound when its loud end is within this of the speech's (dB) */
const OPENING_LOUD = 10
/** the hook's seconds, and the gaps held in them (s) */
export const HOOK = 3
const HOOK_ERROR = 0.5
const HOOK_WARN = 0.3
/** a quiet gap this long after the hook (s): an error, a warning */
const BODY_ERROR = 0.7
const BODY_WARN = 0.45
/** a gap whose loud end is within this of the speech (dB) has sound in it: a laugh, a reaction, a hit */
const GAP_SOUND = 10
/** the room under two joined clips stepping this much (dB): a hard audio jump */
const JOIN_STEP = 10
/** how much of either side of a join its room is read over (s), a frame off the join itself */
const JOIN_SIDE = 0.4

export type HookFinding = { level: "error" | "warn"; at: number; says: string }

/** the opening and the gaps, from the words heard and the levels every 10 ms */
export function hookAndGaps(words: { text: string; start: number; end: number }[], db: number[]): { hook: HookFinding[]; gaps: HookFinding[] } {
  const hook: HookFinding[] = []
  const gaps: HookFinding[] = []
  if (words.length < 3) return { hook, gaps }
  const first = words[0].start
  const speech = pct(words.flatMap((w) => db.slice(Math.floor(w.start * 100), Math.ceil(w.end * 100))), 0.8)
  const opening = pct(db.slice(0, Math.max(1, Math.floor(first * 100))), 0.8)
  const loud = opening > speech - OPENING_LOUD
  if (first > LEAD_WARN + 0.005) {
    const level = first > LEAD_ERROR && !loud ? "error" : "warn"
    hook.push({
      level,
      at: 0,
      says: loud
        ? `the first word comes ${first.toFixed(1)} s in, over sound alone (${opening.toFixed(0)} dB against the speech's ${speech.toFixed(0)}): a hook has words and picture together from the first frame, so open on the first line unless the sound is the hook`
        : `${first.toFixed(1)} s of dead air before the first word ("${words[0].text}"), the opening ${(speech - opening).toFixed(0)} dB under the speech: a hook has sound and picture working together from the first frame. Open on the first line (cut the silent lead-in, or have the line land over the opening shot); a sign or a board people are meant to read is not a hook`,
    })
  }
  for (const g of airGaps(words.map((w) => ({ text: w.text, start: w.start, end: w.end })), HOOK)) {
    if (g.from === 0) continue // the lead-in is the hook pack's
    const inHook = g.from < HOOK
    const over = (x: number) => g.seconds > x + 0.005 // a transcript's times land on 10 ms steps
    // what's in the gap: its loud end against the speech's
    const inGap = pct(db.slice(Math.ceil(g.from * 100), Math.floor(g.to * 100)), 0.8)
    const sound = inGap > speech - GAP_SOUND
    const level = inHook ? (over(HOOK_ERROR) ? "error" : over(HOOK_WARN) ? "warn" : null) : over(BODY_ERROR) && !sound ? "error" : over(BODY_WARN) ? "warn" : null
    if (!level) continue
    const where = `${g.seconds.toFixed(2)} s of ${sound ? "sound with no words" : "dead air"} between "${g.after}" and "${g.before}" at ${g.from.toFixed(1)} s${inHook ? " in the hook" : ""}`
    gaps.push({ level, at: g.from, says: `${where}: cut it to about ${inHook ? 0.15 : 0.25} s. Inside a clip, take() does it (its clips are tight unless given tight: false); at a join, end the clip before sooner or start the next later. Keep it only if the pause is the beat${sound ? " (a laugh, a reaction)" : ""}` })
  }
  return { hook, gaps }
}

/** where one voice clip meets the next on the cut, the room under the words stepping JOIN_STEP dB or more: the quietest
 *  sound (10th percentile) a frame either side, over JOIN_SIDE s */
export function joins(clips: Clip[], fps: number, db: number[]): HookFinding[] {
  const voice = clips.filter((c) => busOf(c) === "voice").sort((a, b) => a.from - b.from)
  const out: HookFinding[] = []
  for (let i = 1; i < voice.length; i++) {
    const a = voice[i - 1]
    const b = voice[i]
    // a join: the next clip starts where this one ends (a frame either way), and they're different takes or a jump in one
    if (Math.abs(b.from - a.to) > 1) continue
    const t = b.from / fps
    const side = (x: number, y: number) => pct(db.slice(Math.max(0, Math.floor(x * 100)), Math.max(0, Math.floor(y * 100))), 0.1)
    const before = side(t - JOIN_SIDE, t - 1 / fps)
    const after = side(t + 1 / fps, t + JOIN_SIDE)
    if (before <= -99 || after <= -99) continue
    const step = after - before
    if (Math.abs(step) < JOIN_STEP) continue
    const name = (c: Clip) => c.src.split("/").pop()?.replace(/\.[^.]+$/, "") ?? c.src
    out.push({ level: "warn", at: t, says: `the room under the words ${step > 0 ? "jumps up" : "drops"} ${Math.abs(step).toFixed(0)} dB at ${t.toFixed(1)} s, where ${name(a)} meets ${name(b)}: a hard audio jump. Run the first clip's sound a beat under the next picture (an L cut) or the next one's in early (a J cut), or lay that take's room tone under the join` })
  }
  return out
}

export const hookPack = check<FileFacts>(
  { id: "hook", text: "the hook opens on words and picture together, no dead air", over: "file", at: ["render", "publish", "done"], needs: ["words", "levels"] },
  async (f) => {
    if (!f.made || f.kind !== "video") return
    const heard = await f.words()
    for (const x of hookAndGaps(heard, f.levels().db).hook) found({ level: x.level, says: x.says, seconds: x.at })
  },
)

export const airgapsPack = check<FileFacts>(
  { id: "airgaps", text: "no dead air between words: tight in the hook, no long pause after, no hard audio jump at a join", over: "file", at: ["render", "publish", "done"], needs: ["words", "levels"] },
  async (f) => {
    if (!f.made || f.kind !== "video") return
    const heard = await f.words()
    const db = f.levels().db
    for (const x of hookAndGaps(heard, db).gaps) found({ level: x.level, says: x.says, seconds: x.at })
    const m = f.manifest
    for (const x of joins(m?.sounds?.clips ?? [], m?.sounds?.fps ?? m?.fps ?? 30, db)) found({ level: x.level, says: x.says, seconds: x.at })
  },
)
