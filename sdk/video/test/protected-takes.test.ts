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

test("a wider pause must not bring back an excluded false start",()=>{
  const words=[{text:"Maybe-",start:0.3,end:0.65},{text:"we",start:0.84,end:0.99},{text:"Restart.",start:1.45,end:1.8}]
  const clean=[[0,0.3],[1.01,1.45],[1.8,2.2]]
  const take=takes({t:{src:"raw.mp4",words,points:{in:clean,out:clean}}})
  expect(()=>take("t",0.75,2)).toThrow(/interrupted/)
  expect(()=>take("t","we",2)).toThrow(/interrupted/)
  expect(take("t",0,2).words[0].text).toBe("Maybe-")
  expect(take("t",1.14,2).words[0].text).toBe("Restart.")
})

test("tightening preserves every active speaker even with sparse or older measured points",()=>{
  const voice=[{text:"Really?",start:.4,end:1.75},{text:"Yes.",start:.61,end:.9}]
  const points={in:[[0,.32],[2.1,2.3]],out:[[1,1.4],[1.9,2.3],[3.2,3.6]]}
  for(const fps of [24,25,30,50,60]){
    for(const next of [[],[{text:"Wow.",start:2.4,end:3}]]){
      const cut=takes({a:{src:"a.mp4",words:voice.concat(next),points}})("a",0,next.length?3.4:2.2,{fps})
      expect(cut.parts[0].endAt/fps).toBeGreaterThanOrEqual(1.75)
      expect(cut.words.map(w=>w.text)).toEqual([...voice,...next].map(w=>w.text))
    }
  }
})
