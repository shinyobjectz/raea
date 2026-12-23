import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { runOnce } from "raea/check"
import { Unmet, type Word } from "../src/media.ts"
import type { FileFacts, Manifest } from "../src/facts.ts"
import words from "../src/packs/words.ts"

const line = (text: string, start = 0): Word[] => text.split(" ").map((text,i) => ({ text, start:start+i*.3, end:start+i*.3+.25 }))
const before = line("A quiet morning.")
const middle = line("We missed the train.", 1)
const after = line("Then we walked.", 2.3)
const plan = [...before, ...middle, ...after]
const voice = { src:"interview.wav", bus:"voice", at:0, from:0, to:105 }
const stem = { fps:30, sounds:{ clips:[voice] } }
async function check(expected: Word[], heard: Word[] | Error, manifest: Manifest = stem, script?: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "export-speech-"))
  try {
    if (script !== undefined) writeFileSync(path.join(dir, "film.lines.txt"), script)
    const f: FileFacts = {
      made:true, kind:"video", abs:path.join(dir,"film.mp4"), manifest, fps:30, seconds:3.5, contract:{kind:"cut"},
      take:(s:string)=>s, takeWords:async()=>expected,
      words:async()=>{ if (heard instanceof Error) throw heard; return heard },
      levels:()=>({start:0,db:Array(350).fill(-20)}),
      root:dir, path:"film.mp4", width:1080, height:1920, stamp:"1", moment:"render",
      scene:async()=>({rate:1,faces:[],scenes:[]}), sheet:()=>"",
    }
    const r = await runOnce([{check:words,on:f,fps:30}])
    expect(r.threw).toEqual([])
    return r.findings.filter(x=>x.severity==="error")
  } finally { rmSync(dir,{recursive:true,force:true}) }
}

test("without a script the final mix must contain the intended sentence at the right time", async()=>{
  for (const heard of [[...before,...after], [...before,...line("Nobody saw those birds.",1),...after], before, [...middle,...after]]) {
    expect((await check(plan,heard)).length).toBeGreaterThan(0)
  }
  expect((await check(plan,[...before,...after]))[0].what).toContain("We missed the train.")
  expect(await check(plan,plan)).toEqual([])
  expect(await check(plan,[...before,...line("We missed the plane.",1),...after])).toEqual([])
  expect(await check(plan,[...before,...after],stem,"A quiet morning. Then we walked.")).toEqual([])
  expect(await check(plan,[...before,...after],stem,"  ")).not.toEqual([])
})

test("the check distinguishes missing speech from intentional silence or an instrumental",async()=>{
  expect(await check(plan,[])).not.toEqual([])
  expect(await check(plan,new Unmet("no recognizer"))).not.toEqual([])
  expect(await check([],[],{},"Please come home.")).not.toEqual([])
  expect(await check([],[],{})).toEqual([])
  expect(await check(plan,[],{ sounds:{ clips:[{...voice,bus:"music"}] } })).toEqual([])
})

test("an unexpected short word at an internal edit survives transcription of a mixed stem", async()=>{
  const want = [...line("Who goes first?"),...line("Do you know?",1)]
  const heard = [...line("Who goes first?"),{text:"Right,",start:.99,end:1.09},...line("Do you know?",1.09)]
  for (const fps of [24,25,30,50,60]) {
    const shot = (frame:number,at:number)=>({frame,videos:[{src:"interview.mov",at}]})
    const frames = [shot(fps-1,1-1/fps),shot(fps,9)]
    const errors=await check(want,heard,{...stem,fps,frames})
    expect(errors[0]?.what).toContain("Right")
    expect(await check(want,want,{...stem,fps,frames})).toEqual([])
    expect(await check(want,heard,{...stem,fps,frames:[frames[0],shot(fps,1)]})).toEqual([])
  }
  expect(await check(want,heard,{fps:30,sounds:{clips:[{...voice,to:30},{...voice,from:30,at:1.01,src:"second.wav"}]}})).not.toEqual([])
})

test("losing the start of a sentence at a camera edit blocks review even within a single audio stem", async()=>{
  const frames = [{frame:29,videos:[{src:"a.mov",at:8}]},{frame:30,videos:[{src:"b.mov",at:3}]}]
  const want = [...before, {text:"It’s",start:.98,end:1.08}, {text:"a",start:1.08,end:1.12}, ...line("great place.",1.12)]
  const got = [...before,...line("Great place.",1)]
  expect(await check(want,got,{...stem,frames})).not.toEqual([])
  const long = [...before,...line("Outstanding news.",1)]
  const clipped = [...before,...line("Standing news.",1)]
  expect(await check(long,clipped,{...stem,frames})).not.toEqual([])
})

test("a repeated word, a stretched timestamp or two overlapping speakers cannot invent a missing sentence",async()=>{
  const actual = line("When you find it you keep it.")
  const repeated = [...actual.slice(0,2), {text:"you",start:.59,end:.62}, ...actual.slice(2)]
  expect(await check(repeated,actual)).toEqual([])
  const first = [{text:"I",start:0,end:1.1},...line("do both.",1.1)]
  const frames = [{frame:29,videos:[{src:"a",at:1}]},{frame:30,videos:[{src:"b",at:1}]}]
  expect(await check(first,[...before,{text:"I",start:1,end:1.1}, ...line("do both.",1.1)],{...stem,frames})).toEqual([])
  const overlap = [...before,...line("That is cool.",1),...line("That is cool.",1.3),...after]
  expect(await check(overlap,[...before,...line("That is cool.",1),...after])).toEqual([])
})

test("read the assembled script across joins, while keeping intentional echoes and complete short replies",async()=>{
  const frames=[{frame:35,videos:[{src:"a.mov",at:2}]},{frame:36,videos:[{src:"b.mov",at:9}]}]
  const cut={...stem,frames}
  const twice=[...line("I made this yesterday."),...line("So, I made this yesterday.",1.2)]
  expect((await check(twice,twice,cut))[0]?.what).toContain("twice")
  expect(await check(twice,twice,stem)).toEqual([])
  expect(await check(twice,twice,cut,twice.map(w=>w.text).join(" "))).toEqual([])
  const short=[...line("Who said that? Yes."),...line("Yes. That was me.",1.2)]
  expect(await check(short,short,cut)).toEqual([])
  const cutOff=[...line("This is really unfin-"),...line("We are leaving.",1.2)]
  expect((await check(cutOff,cutOff,cut))[0]?.what).toContain("unfin-")
  const reaction=[...line("This is really unfin-"),...line("We are leaving.",1.2)]
  expect(await check(reaction,reaction,stem)).toEqual([])
})

test("an audible spoken cut needs independent dialogue to check against, and an explicit script still checks joins",async()=>{
  expect(await check([],plan,{})).not.toEqual([])
  const frames=[{frame:29,videos:[{src:"a.mov",at:3}]},{frame:30,videos:[{src:"b.mov",at:8}]}]
  const got=[...before,{text:"Why",start:.99,end:1.08},...middle]
  expect(await check([],got,{...stem,frames},"A quiet morning. We missed the train.")).not.toEqual([])
})

test("an authored line replaced by different speech fails even when the word counts agree",async()=>{
  expect(await check([],line("Someone saw the stars."),stem,"We missed our plane.")).not.toEqual([])
  expect(await check([],line("Someone saw the stars."),stem,"Someone saw the star.")).toEqual([])
  const no=[...before,...line("No.",1),...after]
  expect(await check(no,[...before,...after])).not.toEqual([])
})

test("a recognizer completing a phrase over a cut cannot certify it with the same guess from the stem",async()=>{
  const frames=[{frame:29,videos:[{src:"one.mov",at:8}]},{frame:30,videos:[{src:"two.mov",at:6}]}]
  const cut={...stem,frames}
  const rush=[{text:"Take",start:.90,end:1},{text:"it",start:1,end:1.02},{text:"home.",start:1.02,end:1.09}]
  const heard=[...rush,...line("Next stop.",1.15)]
  for (const script of [undefined,"Take it home. Next stop."]) {
    const problems=await check(heard,heard,cut,script)
    expect(problems).toHaveLength(1)
    expect(problems[0]?.what).toContain("Take it home.")
  }
  expect(await check(heard,heard,stem)).toEqual([])
  const normal=[...line("Take it home.",.1),...line("Next stop.",1.15)]
  expect(await check(normal,normal,cut)).toEqual([])
  const overlaps=[{...rush[0],start:.3},{...rush[1],start:.8},rush[2]]
  expect(await check(overlaps,overlaps,cut)).toEqual([])
})

test("overlapping speaker timestamps on one track retain the transcript's reading order",async()=>{
  const want=[{text:"Mine.",start:1.23,end:1.64},{text:"Great!",start:1.10,end:1.89}]
  const said=[{text:"Mine.",start:1.18,end:1.54},{text:"Great!",start:1.60,end:1.89}]
  expect(await check(want,said)).toEqual([])
})
