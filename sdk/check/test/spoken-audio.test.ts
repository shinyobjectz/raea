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

import { takes } from "../../video/src/take.tsx"
import { audibleGap } from "../../video/src/airgaps.ts"
test("isolated peaks in a long noisy pause do not hide a usable out point",()=>{
  const db:number[]=Array.from({length:250},(_,i)=>i%13===0 ? -39 : -56)
  expect(audibleGap(db,-23,0,2)).toBeNull()
  for (let i=77;i<106;i++) db[i]=i%3===0 ? -55 : -29
  const span=audibleGap(db,-23,0,2)!
  expect(span[0]).toBeGreaterThan(.45)
  expect(span[0]).toBeLessThan(.78)
  expect(span[1]).toBeGreaterThan(1.05)
  expect(span[1]).toBeLessThan(1.36)
})

test("the quiet closure before a delayed release is never an out point, including after frame rounding",()=>{
  const words=[{text:"Thanks.",start:.38,end:1.4},{text:"Next.",start:2.8,end:3.3}]
  for(const lag of [7,10,12]){
    const db=Array.from({length:355},(_,i)=>i>=38&&i<138||i>=280&&i<330?-23:i%14===0?-39:-55)
    const highDb=db.map((v,i)=>i>=140+lag&&i<156+lag?v-3:v-22)
    const l={start:0,db,highDb}
    const points=gapsOf("talk.mov",words,l)
    expect(clipCheck("talk.mov",.17,1.4,words,l).cuts?.end).toBe(true)
    expect(clipCheck("talk.mov",.17,1.85,words,l).cuts).toBeNull()
    const choose=takes({talk:{src:"talk.mov",words,points}})
    for(const fps of [24,25,30,50,60])for(const tight of [false,.25] as const){
      const clip=choose("talk",.17,1.83,{fps,tight})
      expect(clip.endAt/fps).toBeGreaterThan((156+lag)/100)
      expect(clip.endAt/fps).toBeLessThan(2)
    }
  }
})

test("the next sentence's initial sound does not belong to the preceding word",()=>{
  const db=Array.from({length:330},(_,i)=>i>=45&&i<130 || i>=169&&i<205 ? -19 : -51)
  const highDb=db.map((d,i)=>i>=154 && i<166?d-2:d-20)
  for(const [end,start] of [[1.3,1.6],[1.39,1.4]]){
    const words=[{text:"Done.",start:.45,end},{text:"Start.",start,end:2.2}]
    expect(clipCheck("talk.mov",.1,1.4,words,{start:0,db,highDb}).cuts).toBeNull()
  }
})

test("an isolated dip under a quieter speaker is not a safe sentence boundary",()=>{
  const dialogue=[{text:"Ready?",start:.2,end:1.3},{text:"Now.",start:1.6,end:2.02},{text:"Wait.",start:2.26,end:2.82}]
  const db=Array.from({length:360},(_,i)=>i>=20&&i<130?-11:i>=160&&i<215||i>=226&&i<282?-36:-54)
  db[199]=db[200]=-54
  const heard={start:0,db}
  expect(clipCheck("panel.wav",.04,2,dialogue,heard).cuts?.end).toBe(true)
  expect(clipCheck("panel.wav",.04,2.2,dialogue,heard).cuts).toBeNull()
  const ready=gapsOf("panel.wav",dialogue,heard)
  expect(ready.out.some(([a,b])=>a<=2&&b>=2)).toBe(false)
})
