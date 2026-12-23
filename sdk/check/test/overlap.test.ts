import { expect, test } from "bun:test"
import { clipCheck, checked } from "../src/points.ts"
import { editPoints } from "../src/sound.ts"

const words = [
  { text:"Longer", start:0.5, end:1.4 },
  { text:"a", start:0.7, end:0.94 },
  { text:"reply", start:1.06, end:1.32 },
]
const levels = {start:0, db:Array.from({length:200},(_,i)=>i>=50 && i<140 ? -15 : -53)}
test("a gap for one voice is not a safe seam through another voice",()=>{
  for (const fps of [24,25,30,50,60]) for (const at of [0,1]) {
    const findings=editPoints({from:10,to:10+fps,at,src:"talk.mov"},fps,words,levels)
    expect(findings.some(x=>x.level==="error" && x.says.includes("Longer"))).toBe(true)
  }
  expect(clipCheck("talk",0,1,words.slice(1),levels).cuts).toBeNull()
})
test("an unavailable waveform cannot certify a clip with speech",()=>{
  const empty={start:0,db:[]}
  expect(clipCheck("talk",0,1.6,words,empty).unverified).toBe(true)
  expect(checked([{from:0,to:1.6}],"talk",words,empty)[0][2]).toBe("unverified")
  expect(clipCheck("silent",0,1.6,[],empty).cuts).toBeNull()
})
