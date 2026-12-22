import { expect,test } from "bun:test"
import { interviewFindings } from "../src/packs/interview.ts"
const footage = (y:number,h:number) => ({frame:1,videos:[{box:[0,y,1080,h]}]})
const voice = {src:"talk.mp4",from:0,to:300,at:2}
const hit = {src:"cut.wav",bus:"sfx",from:90,to:96,at:0}
const render = {width:1080,height:1920,frames:Array.from({length:20},()=>footage(420,910)),sounds:{clips:[voice]}}
test("native street interviews flag a persistent picture inside top and bottom panels and a missing sound cue",()=>{
  const findings=interviewFindings("Street interviews. Keep it loose.", render)
  expect(findings.map(x=>x.level)).toEqual(["error","warn"])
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
