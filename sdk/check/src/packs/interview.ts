import type { Manifest } from "../facts.ts"
import { busOf } from "../sound.ts"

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
  const clips=m.sounds?.clips ?? []
  if (clips.some(c=>busOf(c)==="voice") && !clips.some(c=>busOf(c)==="sfx" && c.to>c.from)
    && !/\b(?:(?:no|without|avoid|skip)\s+(?:added\s+|any\s+)?(?:sfx|sound effects?)|(?:natural|original|location) (?:sound|audio) only)\b/i.test(brief)) {
    const required=/\b(?:use|add|include|with|require)\s+(?:subtle\s+|timed\s+)?(?:sfx|sound effects?)\b/i.test(brief)
    issues.push({level:required?"error":"warn",says:"No separate sound effect accompanies this interview. Check the location sound and tie any added accent to a specific action or reaction without covering speech."})
  }
  return issues
}
