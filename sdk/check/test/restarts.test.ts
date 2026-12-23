import { expect, test } from "bun:test"
import { editPoints } from "../src/sound.ts"
import { gapsOf } from "../src/points.ts"
import type { Word } from "../src/media.ts"

const cut = (at:number, words:Word[], db:number[]) => editPoints(
  {src:"speech.mov",from:0,to:Math.round((2.9-at)*1000),at},1000,words,{start:0,db},
).some(f=>f.level==="error" && f.at===0)
const offered = (at:number, words:Word[], db:number[]) =>
  gapsOf("speech.mov",words,{start:0,db}).in.some(([a,b])=>a<=at && at<=b)

test("a quieter sentence tail at a word boundary is still speech", () => {
  const words=[{text:"Ready?",start:.5,end:1},{text:"Start",start:1,end:1.4},{text:"here.",start:1.4,end:2.4}]
  const db=Array(330).fill(-55).fill(-10,50,240).fill(-24,93,108)
  expect(cut(1,words,db)).toBe(true)
  expect(offered(1,words,db)).toBe(false)
  expect(cut(1,words,[])).toBe(false)
  expect(cut(1,words,Array(330).fill(-100))).toBe(false)
  db.fill(-55,95,105)
  expect(cut(1,words,db)).toBe(false)
  expect(offered(1,words,db)).toBe(true)
})

test("a quiet point before a detached restart can leave a syllable on the front of the line", () => {
  const words=[{text:"begin-",start:.25,end:.7},{text:"let",start:.86,end:1.02},{text:"us",start:1.5,end:1.73},{text:"start.",start:1.73,end:2.4}]
  const db=Array(330).fill(-55).fill(-18,25,70).fill(-21,86,102).fill(-16,150,240)
  expect(cut(.78,words,db)).toBe(true)
  expect(offered(.78,words,db)).toBe(false)
  expect(cut(1.3,words,db)).toBe(false)
  expect(offered(1.3,words,db)).toBe(true)
  expect(cut(.78,words.map(w=>w.text==="let"?{...w,text:"Yes!"}:w),db)).toBe(false)
  expect(cut(.78,words,db.slice().fill(-18,102,150))).toBe(false)
})
