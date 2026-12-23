import type { Manifest, ManifestText } from "../facts.ts"
import { busOf, joined } from "../sound.ts"

// Verify the visible treatment against the source brief. A short reaction card
// is fine. A whole portrait interview confined to the middle strip isn't.
export function interviewFindings(brief: string, m: Manifest) {
  const issues: {level:"error"|"warn";says:string}[]=[]
  const {width:w,height:h}=m
  if (!w || !h || w >= h || !/\b(street[- ]interviews?|man[- ]on[- ]the[- ]street|ugc|user[- ]generated content)\b/i.test(brief)) return issues
  let samples=0, framed=0
  for (const frame of m.frames ?? []) {
    let top=h, bottom=0
    for (const video of frame.videos ?? []) {
      const v=video as {box?:number[];opacity?:number}
      if (!Array.isArray(v?.box) || (v.opacity ?? 1)<0.1) continue
      const [x,y,width,height]=v.box
      if (!(height>0 && width>0 && x<w && x+width>0 && y<h && y+height>0)) continue
      top=Math.min(top,y)
      bottom=Math.max(bottom,y+height)
    }
    if (bottom<=top) continue
    samples++
    if (top>h*0.12 && bottom<h*0.88 && bottom-top<h*0.7) framed++
  }
  if (samples>=8 && framed/samples>=0.8 && !/\b(?:use|keep|add|require)\s+(?:a\s+)?(?:branded\s+)?(?:frame|borders?|panels?|letterbox)\b/i.test(brief))
    issues.push({level:"error",says:`The interview sits between large panels for ${Math.round(100*framed/samples)}% of sampled footage. Reframe around the people, keep reactions visible and time captions to the dialogue.`})
  const fps = m.sounds?.fps ?? m.fps ?? 30
  const duration = m.length ?? Infinity
  const clips = (m.sounds?.clips ?? []).filter(c => c.src && c.to > Math.max(0,c.from) && c.from < duration && (c.gainDb ?? 0) > -70)
  if (!clips.some(c => busOf(c) === "voice")) return issues
  const music = clips.filter(c => busOf(c) === "music")
  const bed = music.some(c => Math.min(duration,c.to) - Math.max(0,c.from) >= Math.min(fps,duration))
  const cues = joined(clips.filter(c => busOf(c) === "sfx"), fps)
  const effects = cues.length > 0
  const [score, cue] = directions(brief)
  const frames = m.frames ?? []
  const motion = captionMotion(frames)
  const still = /\b(?:static (?:text|captions?)|no (?:animation|motion)|unanimated captions?)\b/i.test(brief)
  const bare = !music.length && !effects && score === "open" && cue === "open" && (m.length ?? 0) >= 3*fps
  if (bare) {
    issues.push({level:"warn",says:"This interview has only dialogue. Check whether the brief calls for a quiet instrumental music bed or the location recording alone."})
  } else {
    if (score === "off" && music.length) issues.push({level:"error",says:"The brief excludes music. Remove the backing track."})
    if (cue === "off" && effects) issues.push({level:"error",says:"The brief excludes added effects. Remove the separate sound cues."})
    if (!bed && score !== "off" && (score === "required" || m.length))
      issues.push({level:score === "required" ? "error" : "warn",says:"No music bed was found in the edit. Check the brief and references for a backing track and duck it under the voices."})
    if (!effects && cue === "required")
      issues.push({level:"error",says:"No separate sound effect accompanies this interview. Check the location sound and tie any added accent to a specific action or reaction without covering speech."})
  }
  if (cue === "open" || cue === "optional") {
    const counts = new Map<string,number>()
    for (const c of cues) {
      const key = c.src+"@"+Math.round(c.at*fps)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key,count)
      if (count === 3) issues.push({level:"warn",says:`The same sound repeats at ${(c.from/fps).toFixed(2)} s. Review it with picture. Keep it only if the action, transition or recurring motif earns it.`})
    }
  }
  if (frames.length && !still) {
    const requested = /\b(?:animat(?:e|ed|ing)|kinetic) (?:the )?(?:captions?|text|subtitles?)\b/i.test(brief)
    if (motion === "static" || (requested && motion === "absent" && frames.length === m.length))
      issues.push({level:requested ? "error" : "warn",says:"No text motion was measured. Tie a short caption entrance or emphasis to the spoken phrase and keep the words readable."})
  }
  return issues
}

type Direction = "off" | "open" | "optional" | "required"

// Only direct instructions impose a requirement. A mention in a reference,
// a negative instruction or a conditional recommendation is different.
function directions(brief:string): [Direction,Direction] {
  if (/\b(?:(?:natural|original|location|street|production) (?:sound|audio) only|(?:dialogue|dialog|voice)[ -]only|no added audio)\b/i.test(brief)) return ["off","off"]
  const tracks:[Direction,Direction] = ["open","open"]
  const instruction = /\b(no|without|avoid|skip|omit|(?:do not|don['’]t|never) (?:add|use|include)|use|add|include|with|require)\s+((?:(?:a|an|any|added|subtle|light|background|fresh|low|timed|instrumental|soft|natural|quiet|upbeat|transition),?\s+)*(?:music|instrumental(?: bed)?|soundtrack|background track|sfx|sound effects?|foley)(?:\s+(?:or|and)\s+(?:music|sfx|sound effects?|foley))?)\b(\s+(?:if|when|where)\b)?/gi
  for (const [,verb,what,condition] of brief.matchAll(instruction)) {
    const mode = /^(use|add|include|with|require)$/i.test(verb) ? (condition ? "optional" : "required") : "off"
    if (/music|instrumental|soundtrack|background track/i.test(what)) tracks[0] = mode
    if (/sfx|sound effects?|foley/i.test(what)) tracks[1] = mode
  }
  return tracks
}

// Compare the same visible phrase over consecutive frames. A different caption,
// or a camera move underneath fixed type, is not evidence of text animation.
function captionMotion(frames:NonNullable<Manifest["frames"]>) {
  let samples = 0
  const seen = new Map<string, { frame:number; box:number[]; opacity:number }>()
  const isCaption = (t: ManifestText) => t.caption === true
  const marked = frames.some(f => f.text?.some(isCaption))
  for (const frame of frames) for (const t of frame.text ?? []) {
    if (marked && !isCaption(t)) continue
    const box = t.ink ?? t.box
    if (!box || !t.text.trim() || (t.opacity ?? 1) <= 0.05) continue
    const prev = seen.get(t.text)
    if (prev && frame.frame === prev.frame + 1) {
      samples++
      if (Math.abs(prev.opacity-(t.opacity ?? 1)) > .04 || box.some((x,i) => Math.abs(x-prev.box[i]) >= 2)) return "moving"
    }
    seen.set(t.text, {frame:frame.frame, box, opacity:t.opacity ?? 1})
  }
  return samples >= 8 ? "static" : seen.size ? "unknown" : "absent"
}
