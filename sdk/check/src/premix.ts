// Verify edits hidden by a flattened dialogue track. A picture edit may just
// be a cutaway. Only check a camera boundary when the voice follows that
// recording up to the boundary and does not continue on its original clock.
import type { Clip, FileFacts } from "./facts.ts"
import { freshBeside, type Levels, type Word } from "./media.ts"
import { editPoints, midLine, opensOnTail, type Finding } from "./sound.ts"
import { cameraRuns, norm, cutShort } from "./dialogue.ts"
import { quote } from "./text.ts"
import { pct } from "../../video/src/heard.ts"

function follows(raw: Levels, mix: Levels, a: number, b: number, length: number, varying: boolean, confidence = .82) {
  const i = Math.round((a - raw.start) * 100), j = Math.round((b - mix.start) * 100)
  const n = Math.floor(length*100)
  if (n < 15 || i < 0 || j < 0 || i+n > raw.db.length || j+n > mix.db.length) return false
  const db = raw.db.slice(i,i+n)
  if (varying && pct(db,.9) - pct(db,.1) < 6) return false
  const difference = db.map((d,k) => d - mix.db[j+k])
  const gain = pct(difference,.5)
  if (pct(difference.map(d => Math.abs(d-gain)),.8) < 3) return true
  // Compression and a bed change the dynamic range. Check the shape of the
  // level envelope after subtracting the mean of each recording.
  const other = mix.db.slice(j,j+n)
  const center = (xs: number[]) => {
    const mean = xs.reduce((a,b) => a+b,0)/xs.length
    return xs.map(x => x-mean)
  }
  const dot = (a:number[], b:number[]) => a.reduce((s,x,k) => s+x*b[k],0)
  const x = center(db), y = center(other)
  return dot(x,y) > confidence*Math.sqrt(dot(x,x)*dot(y,y))
}

export async function checkPremix(f: FileFacts, voice: Clip, rate: number, spoken: Word[], mix: Levels) {
  const out: Finding[] = []
  const shots = cameraRuns(f.manifest)
  const fps = f.manifest?.fps ?? rate
  for (const [i,shot] of shots.entries()) {
    const length = (shot.to-shot.from)/fps
    const start = voice.at + shot.from/fps - voice.from/rate
    if (length < .45 || shot.from/fps < voice.from/rate || shot.to/fps > voice.to/rate) continue
    const file = f.take(shot.src)
    // Don't launch transcription jobs for unrelated B-roll.
    if (!file || !freshBeside(file,"words.json") || file === f.take(voice.src)) continue
    const raw = f.levels(shot.at-.5,shot.at+length+.5,file)
    const window = Math.min(.9,length-.06)
    // A sound cue can hide the earlier part of a match. Require stronger
    // correlation to identify the source from the last half second alone.
    const matches = (tail: boolean) => [window, .5].some(size => {
      if (size > window) return false
      const offset = tail ? length-size-.03 : .03
      return follows(raw,mix,shot.at+offset,start+offset,size,true,size <= .5 ? .9 : .82)
    })
    const continues = (offset: number) => follows(raw,mix,shot.at+offset,start+offset,.18,false)
    const head = matches(false) && (shot.from/fps === voice.from/rate || !continues(-.18))
    const tail = matches(true) && (shot.to/fps === voice.to/rate || !continues(length))
    if (!head && !tail) continue
    const words = await f.takeWords(file)
    // Two recognitions may miss the same exchange, or time a single token
    // over the whole thing. Only infer missing speech if the source audio
    // also follows the track through the middle of the shot.
    const inside = (ws:Word[], t:number) => ws.filter(w => {
      const mid = (w.start+w.end)/2
      return t <= mid && mid < t+length && norm(w.text)
    })
    const said = inside(words,shot.at)
    if (said.length >= 5 && inside(spoken,start).length*3 < said.length) {
      const offset = (length-window)/2
      if (follows(raw,mix,shot.at+offset,start+offset,window,true)) {
        const line = quote(said.map(w => w.text).join(" "),100)
        out.push({level:"error",kind:"manifest",at:shot.from/fps,says:`The source says “${line}” but the dialogue transcript covers less than a third of this exchange. Transcribe the isolated passage and verify it against the final mix.`})
      }
    }
    // A stem and its export can agree on a fragment. Check the original word
    // on the source clock even when no transcript discrepancy survived mixing.
    if (tail) {
      const last = words.findLast(w => Math.abs(w.end-shot.at-length) <= .06)
      const got = spoken.findLast(w => Math.abs(w.end-start-length) <= .14)
      if (last && got && cutShort(norm(last.text),norm(got.text)) && norm(last.text).startsWith(norm(got.text)))
        out.push({level:"error", kind:"edit-in-word", at:shot.to/fps, says:`The recording ends this line with “${last.text}” but the dialogue track stops at “${got.text}”. Keep the whole word from the source.`})
    }
    const issues = [...editPoints(shot,fps,words,raw),midLine(shot,fps,words,shots[i+1]),opensOnTail(shot,fps,words,shots[i-1])]
    for (const x of issues) if (x && x.level === "error" && ((head && x.at === shot.from/fps) || (tail && x.at === shot.to/fps))) out.push(x)
  }
  return out
}
