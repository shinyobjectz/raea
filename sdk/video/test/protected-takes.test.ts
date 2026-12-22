import { expect,test } from "bun:test"
import { takes } from "../src/take"

test("protect the audible interior of a transcript gap even when both ends of the skip are quiet",()=>{
  const words=[{text:"Go.",start:0.3,end:0.8},{text:"Attempt.",start:2.5,end:3.3},{text:"Reaction.",start:4.6,end:5.2}]
  const clean=[[0,0.3],[0.8,1.1],[2.35,2.5],[3.3,4.6],[5.2,5.7]]
  const take=takes({street:{src:"a.mp4",words,points:{in:clean,out:clean,protected:[[1.13,2.32]]}}})
  const clip=take("street",0,5.5)
  expect(clip.parts.some(p=>p.startFrom<=33 && p.endAt>=70)).toBe(true)
  expect(clip.parts.length).toBe(2)
  expect(clip.parts[1].at).toBe(clip.parts[0].frames)
  const longer=take("street",0,5.5,{tight:0.6})
  const caption=(c:typeof clip)=>c.words.find(w=>w.text==="Reaction.").from
  expect(caption(longer)-caption(clip)).toBe(longer.frames-clip.frames)
  const lead=take("street",1,3.6)
  expect(lead.startFrom).toBeLessThanOrEqual(33)
})

test("before measured points arrive a transcript gap alone cannot delete audio",()=>{
  const words=[{text:"Ready?",start:0.2,end:0.6},{text:"Answer.",start:2.3,end:3}]
  const clip=takes({t:{src:"raw.mp4",words}})("t",0,3.6)
  expect(clip.rough).toBe(true)
  expect(clip.parts).toHaveLength(1)
})
