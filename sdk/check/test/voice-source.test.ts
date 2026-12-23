import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileFacts } from "../src/facts.ts"
import { soundOf } from "../src/packs/sound.ts"

test("a dialogue premix retains source checks only where it follows the actual camera audio",async()=>{
  const dir = mkdtempSync(path.join(tmpdir(),"voice-source-"))
  try {
    const src="take.mov"
    const voice="dialogue.wav"
    const words=[{text:"That’s",start:.6,end:1.1},{text:"ours.",start:1.1,end:1.5}]
    for (const file of [src,voice,"film.txt","take.words.json"]) writeFileSync(path.join(dir,file),JSON.stringify(words))
    const f=fileFacts("film.txt",dir,"render",{kind:"cut"})
    const fps=30
    const camera=Array.from({length:250},(_,i)=>i>=60 && i<143 ? -22+6*Math.sin(i/3) : -57)
    const highDb=camera.map((d,i)=>i>=159 && i<170? d-3 : d-23)
    f.takeWords=async file=>file.endsWith(src)?words:[{text:"Ours.",start:1.1,end:1.5}]
    const verify=async(mix:number[],frames:number)=>{
      f.manifest={fps,frames:Array.from({length:frames},(_,frame)=>({frame,videos:[{src,at:frame/fps}]})),
        sounds:{clips:[{src:voice,bus:"voice",from:0,to:Math.max(frames,Math.floor(mix.length*.3)),at:0}]}}
      f.levels=(_a,_b,file)=>file?.endsWith(src)?{start:0,db:camera,highDb}:{start:0,db:mix}
      return (await soundOf(f)).findings.filter(x=>x.says.includes(src))
    }
    const premix=camera.map(d=>d+4)
    expect((await verify(premix.slice(0,150),45)).some(x=>x.kind==="edit-on-sound")).toBe(true)
    expect(await verify(premix.slice(0,195),58)).toEqual([])
    expect(await verify(camera.map((_,i)=>-25+5*Math.sin(i/13)),45)).toEqual([])
    // Picture changes but the speaker continues through the shot boundary.
    expect(await verify(premix,45)).toEqual([])
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

test("a source word cut short before premixing is caught even if the final transcript agrees with the premix",async()=>{
  const dir = mkdtempSync(path.join(tmpdir(),"voice-source-"))
  try {
    const src="field.mov", voice="speech.wav"
    for (const file of [src,voice,"project.txt","field.words.json"]) writeFileSync(path.join(dir,file),"[]")
    const f=fileFacts("project.txt",dir,"render",{kind:"cut"})
    f.manifest={fps:30,frames:Array.from({length:60},(_,frame)=>({frame,videos:[{src,at:frame/30}]})),
      sounds:{clips:[{src:voice,bus:"voice",from:0,to:60,at:0}]}}
    const db=Array.from({length:250},(_,i)=>i<190?-23+7*Math.sin(i/4):-60)
    f.levels=()=>({start:0,db})
    f.takeWords=async file=>[{text:file.endsWith(src)?"Outstanding.":"Outstan.",start:.4,end:1.98}]
    expect((await soundOf(f)).findings.some(x=>x.says.includes("Outstanding") && x.says.includes("Outstan.") && x.level==="error")).toBe(true)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})

test("matching camera audio exposes whole exchanges missing even from the voice transcript",async()=>{
  const dir = mkdtempSync(path.join(tmpdir(),"missing-exchange-"))
  try {
    const src="live.mov", voice="dialogue.wav"
    for (const file of [src,voice,"cut.txt","live.words.json"]) writeFileSync(path.join(dir,file),"[]")
    const f=fileFacts("cut.txt",dir,"render",{kind:"cut"})
    const question="Which street did you take?".split(" ").map((text,i)=>({text,start:.1+.4*i,end:.44+.4*i}))
    const db=Array.from({length:220},(_,i)=>-23+7*Math.sin(i/4))
    f.manifest={fps:30,frames:Array.from({length:66},(_,frame)=>({frame,videos:[{src,at:frame/30}]})),
      sounds:{clips:[{src:voice,bus:"voice",from:0,to:66,at:0}]}}
    const run=async(words:typeof question,mix=db)=>{
      f.levels=(_a,_b,file)=>({start:0,db:file?.endsWith(src)?db:mix})
      f.takeWords=async file=>file.endsWith(src)?question:words
      return (await soundOf(f)).findings.filter(x=>x.says.includes("Which street"))
    }
    expect(await run([])).toHaveLength(1)
    expect(await run([{text:"Sure.",start:0,end:2.1}])).toHaveLength(1)
    expect(await run(question)).toHaveLength(0)
    expect(await run([],db.map((_,i)=>-23+7*Math.sin(i/15)))).toHaveLength(0)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
