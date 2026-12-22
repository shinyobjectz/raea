import { opensOnTail } from "../src/sound.ts"
import { expect, test } from "bun:test"
import { hookAndGaps } from "../src/packs/hook.ts"
import { clipCheck, gapsOf } from "../src/points.ts"
import { tighten } from "../../video/src/airgaps.ts"

const words = [{text:"Okay.", start:0, end:0.31}, {text:"Go.", start:0.4, end:0.8}, {text:"Ingredient.", start:2.47, end:3.33}]
const levels = (voice:boolean) => Array.from({length:400},(_,i)=>i<80 || i>=247 && i<333 ? -18 : voice && i>=117 && i<240 ? -23 : -52)
test("a late timestamp never turns the audible start of a pronunciation into dead air",()=>{
  const db=levels(true)
  const issue=hookAndGaps(words,db).gaps[0]
  expect(issue.level).toBe("warn")
  expect(issue.says).not.toContain("cut it")
  expect(tighten(words,{levels:db}).cuts.some(c=>c.to>1.17 && c.from<2.40)).toBe(false)
  expect(hookAndGaps(words,levels(false)).gaps[0].level).toBe("error")
  expect(tighten(words,{levels:levels(false)}).saved).toBeGreaterThan(1)
})

test("a start inside a spoken gap is blocked in both preparation and the final check",()=>{
  const l={start:0, db:levels(true)}
  const points=gapsOf("line.mp4",words,l)
  expect(points.protected?.length).toBeGreaterThan(0)
  expect(points.in.some(([a,b])=>a<=2.35 && b>=2.35)).toBe(false)
  expect(clipCheck("line.mp4",2.35,3.6,words,l).cuts?.start).toBe(true)
  expect(clipCheck("line.mp4",1,3.6,words,l).cuts).toBeNull()
  expect(clipCheck("line.mp4",2.35,3.6,words,{...l,db:levels(false)}).cuts).toBeNull()
})


test("a false start must not leave a lone fragment at the opening, while a complete reaction is allowed",()=>{
  const clip = {src:"interview.mp4",at:2.4,from:0,to:8}
  const before = {text:"wait-",start:2,end:2.33}
  const syllable = {text:"can",start:2.44,end:2.61}
  expect(opensOnTail(clip,24,[before,syllable],undefined)?.kind).toBe("fragment")
  expect(opensOnTail(clip,24,[before,{...syllable,text:"Yes!"}],undefined)).toBeNull()
})

test("trimming keeps the onset even when the requested deletion would end in a brief acoustic dip",()=>{
  const db=levels(true).map((v,i)=>i>=180&&i<184?-58:v)
  expect(tighten(words,{levels:db}).cuts.every(c=>c.to<=1.17 || c.from>=2.40)).toBe(true)
})

test("a manual jump between two quiet points cannot remove an untranscribed answer",async()=>{
  const {soundOf} = await import("../src/packs/sound.ts")
  const clips=[{src:"line.mp4",at:0,from:0,to:30},{src:"line.mp4",at:2.45,from:30,to:65}]
  const check=async(active:boolean,wordList=words)=>{
    const f={manifest:{sounds:{fps:30,clips}},take:(s:string)=>s,takeWords:async()=>wordList,levels:()=>({start:0,db:levels(active)})}
    return (await soundOf(f as unknown as Parameters<typeof soundOf>[0])).findings.some(x=>x.says.includes("untranscribed"))
  }
  expect(await check(true)).toBe(true)
  expect(await check(false)).toBe(false)
  expect(await check(true,[...words,{text:"discarded",start:1.12,end:2.37}])).toBe(false)
})

test("quieter replies stay intact across different speaking speeds and onset delays",()=>{
  for(const lag of [0.36,0.5,0.87])for(const gain of [-11,-6,0,4]){
    const onset=words[2].start-lag
    const db=levels(false).map((d,i)=>i/100>=onset && i<333 ? -18+gain-5*Math.sin(i)**2 : d)
    expect(hookAndGaps(words,db).gaps[0].level).toBe("warn")
    expect(tighten(words,{levels:db}).cuts.every(c=>c.to<=onset+0.01)).toBe(true)
  }
})
