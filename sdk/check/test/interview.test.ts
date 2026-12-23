import { expect,test } from "bun:test"
import { interviewFindings } from "../src/packs/interview.ts"
const footage = (y:number,h:number) => ({frame:1,videos:[{box:[0,y,1080,h]}]})
const voice: import("../src/facts.ts").Clip = {src:"talk.mp4",from:0,to:300,at:2}
const hit = {src:"cut.wav",bus:"sfx",from:90,to:96,at:0}
const render = {width:1080,height:1920,frames:Array.from({length:20},()=>footage(420,910)),sounds:{clips:[voice]}}
test("native street interviews flag a persistent picture inside top and bottom panels without asking for extra cues",()=>{
  const findings=interviewFindings("Street interviews. Keep it loose.", render)
  expect(findings.map(x=>x.level)).toEqual(["error"])
  expect(interviewFindings("UGC. Add sound effects.",render).map(x=>x.level)).toEqual(["error","error"])
  expect(interviewFindings("Street interview. No sound effects.",render)).toHaveLength(1)
  expect(interviewFindings("Studio product demo.",render)).toEqual([])
  expect(interviewFindings("Street interview.",{...render,width:1920,height:1080})).toEqual([])
  expect(interviewFindings("Street interview.",{...render,frames:[],sounds:{clips:[voice,hit]}})).toEqual([])
})
test("short title cards, full-frame cuts, and stacked footage can pass",()=>{
  const full={...render,frames:[footage(420,900),...Array.from({length:12},()=>footage(0,1920))],sounds:{clips:[voice,hit]}}
  expect(interviewFindings("UGC",full)).toEqual([])
  const stacked={...full,frames:render.frames.map(f=>({...f,videos:[{box:[0,0,1080,960]},{box:[0,960,1080,960]}]}))}
  expect(interviewFindings("UGC",stacked)).toEqual([])
})

const bed={src:"bed.wav",bus:"music",from:0,to:300,at:0}
const interview=(audio:typeof voice[], moving=false)=>({
  width:1080,height:1920,fps:30,length:300,sounds:{clips:[voice,...audio]},
  frames:Array.from({length:300},(_,frame)=>({
    ...footage(0,1920),frame,
    text:[{caption:true,text:"Line "+Math.floor(frame/20),ink:[100,1000,400+(moving?Math.min(4,frame%20)*6:0),70]}]
  }))
})
test("a bare vertical interview with static phrases gets actionable feedback",()=>{
  const issues=interviewFindings("Street interview",interview([]))
  expect(issues.some(x=>x.level==="warn" && /music/i.test(x.says))).toBe(true)
  expect(issues.some(x=>/motion/i.test(x.says))).toBe(true)
  expect(interviewFindings("Street interview",interview([bed,hit],true))).toEqual([])
})
test("requests for music, effects and animated captions are independent, including exclusions",()=>{
  const brief="UGC. Add instrumental music. Use timed sound effects. Animate the captions."
  const missing=(clips:typeof voice[],moving=false)=>interviewFindings(brief,interview(clips,moving)).filter(x=>x.level==="error")
  expect(missing([])).toHaveLength(3)
  expect(missing([hit],true)).toHaveLength(1)
  expect(missing([bed])).toHaveLength(2)
  expect(missing([bed,hit],true)).toHaveLength(0)
  expect(missing([{...bed,to:1},hit],true)).toHaveLength(1)
  expect(missing([bed,{...hit,gainDb:-100}],true)).toHaveLength(1)
  expect(interviewFindings("UGC. No music or sound effects. Static captions.",interview([]))).toEqual([])
  expect(interviewFindings("Street interviews. Location sound only. No animation.",interview([]))).toEqual([])
  expect(interviewFindings("Studio interview",interview([]))).toEqual([])
})

test("conditional music stays optional and explicit exclusions are honored in the actual mix",()=>{
  const errors=(brief:string,extra:typeof voice[])=>interviewFindings("UGC. "+brief,interview(extra,true)).filter(x=>x.level==="error")
  expect(errors("Use a subtle, fresh instrumental bed when it helps.",[hit])).toHaveLength(0)
  expect(errors("Use a subtle, fresh instrumental bed when it helps.",[])).toHaveLength(0)
  expect(errors("No music or SFX.",[bed,hit])).toHaveLength(2)
  expect(errors("Don't add music. Use timed effects.",[hit])).toHaveLength(0)
  expect(errors("Dialogue only.",[bed])).toHaveLength(1)
  expect(errors("Include music and sound effects.",[bed])).toHaveLength(1)
  expect(errors("Include music and sound effects.",[hit])).toHaveLength(1)
  expect(errors("Include music.",[{...bed,from:299,to:620}])).toHaveLength(1)
})

test("a finished interview does not need a sound cue quota",()=>{
  expect(interviewFindings("UGC",interview([bed],true))).toEqual([])
  expect(interviewFindings("UGC. Use sound effects where useful.",interview([bed],true))).toEqual([])
  expect(interviewFindings("UGC. Add transition sound effects.",interview([bed],true)).some(x=>x.level==="error")).toBe(true)
  const inserts=[0,1,2,3].map(i=>({...hit,from:i*35,to:i*35+6}))
  expect(interviewFindings("UGC",interview([bed,...inserts.map((h,i)=>({...h,at:i}))],true))).toEqual([])
  expect(interviewFindings("UGC",interview([bed,...inserts],true)).some(x=>x.says.includes("repeats"))).toBe(true)
})
