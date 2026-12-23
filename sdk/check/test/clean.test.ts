import { test } from "bun:test"
import assert from "node:assert/strict"
import type { Clip } from "../src/facts.ts"
import type { Levels } from "../src/media.ts"
import { slice, withUse } from "../src/packs/clean.ts"
import { editPoints } from "../src/packs/sound.ts"

// a take: "very" 1.00-1.40, "loud" 1.50-1.90, "next" 2.40-2.80, and "so" 3.00-3.30 running straight on into "this"
// 3.30-3.60; speech at -20 dB, the street at -50
const words = [
  { text: "very", start: 1.0, end: 1.4 },
  { text: "loud", start: 1.5, end: 1.9 },
  { text: "next", start: 2.4, end: 2.8 },
  { text: "so", start: 3.0, end: 3.3 },
  { text: "this", start: 3.3, end: 3.6 },
]
const db: number[] = []
for (let t = 0; t < 6; t += 0.01) db.push(words.some((w) => t >= w.start - 0.005 && t <= w.end + 0.005) ? -20 : -50)
const take: Levels = { start: 0, db }
const levels = (a: number, b: number) => slice(take, a, b)
const fps = 30
const clip = (at: number, dur: number): Clip => ({ key: "n1", from: 30, to: 30 + Math.round(dur * fps), src: "footage/take.mov", at, gainDb: 0, bus: "voice" })
const use = (says: string) => {
  const m = /\. Use footage\/take\.mov (\d+\.\d+)-(\d+\.\d+) s for this clip/.exec(says)
  return m ? [Number(m[1]), Number(m[2])] : null
}
/** whether a span, as a render may place it (each edge up to half a frame off), cuts no word */
const passes = ([a, b]: number[]) =>
  [-1 / 60, 0, 1 / 60].every((d) => !editPoints(clip(a + d, b - a), fps, words, take).some((x) => x.kind === "edit-in-word"))

test("a cut word's finding names the span to use, both edges clean even half a frame off (12-08, round 88)", () => {
  // out at 1.70, inside "loud"
  const found = withUse(editPoints(clip(0.9, 0.8), fps, words, take), clip(0.9, 0.8), fps, words, levels, editPoints)
  const cut = found.filter((x) => x.kind === "edit-in-word")
  assert.equal(cut.length, 1)
  const span = use(cut[0].says)
  assert.ok(span, cut[0].says)
  assert.equal(span[0], 0.9, "the clean edge is kept")
  assert.ok(passes(span), `${span} passes the check`)
  assert.ok(Math.abs(span[1] * 30 - Math.round(span[1] * 30)) < 0.05, "on the frame grid (to the ms)")
  // in at 3.15, inside "so" where it runs on into "this"
  const inSo = withUse(editPoints(clip(3.15, 1.0), fps, words, take), clip(3.15, 1.0), fps, words, levels, editPoints)
  const s2 = use(inSo.find((x) => x.kind === "edit-in-word")?.says ?? "")
  assert.ok(s2 && passes(s2), `${s2}`)
})

test("a clip that cuts nothing is said as it was, and one with no clean place near says no span", () => {
  const ok = editPoints(clip(0.9, 1.2), fps, words, take)
  assert.deepEqual(withUse(ok, clip(0.9, 1.2), fps, words, levels, editPoints), ok)
  // two voices over each other all the way through reach: nowhere clean to move to
  const long = [{ text: "aaaa", start: 0, end: 2.4 }, { text: "bbbb", start: 0.2, end: 4.9 }]
  const db2: number[] = []
  for (let t = 0; t < 6; t += 0.01) db2.push(t < 4.9 ? -20 : -50)
  const l2: Levels = { start: 0, db: db2 }
  const f = editPoints(clip(2.0, 0.5), fps, long, l2)
  assert.ok(f.some((x) => x.kind === "edit-in-word"))
  const w = withUse(f, clip(2.0, 0.5), fps, long, (a, b) => slice(l2, a, b), editPoints)
  assert.ok(w.every((x) => !/\. Use /.test(x.says)))
})

test("a measured consonant gets a checked repair on the actual frame grid", () => {
  const line = [{text:"First.",start:.3,end:.9},{text:"Second.",start:1.2,end:1.8}]
  const wave = {start:0,db:db.map((_,i)=> i>=30&&i<=90||i>=120&&i<=180 ? -13 : i>=180&&i<190 ? -29 : -55),
    highDb:db.map((_,i)=>i>=181&&i<190 ? -31 : -67)}
  for(const rate of [24,25,30,50,60]){
    const c={...clip(0,1.9),to:30+Math.round(rate*1.9)}
    const errors=editPoints(c,rate,line,wave)
    const fixed=withUse(errors,c,rate,line,(a,b)=>slice(wave,a,b),editPoints)
    const span=use(fixed.find(x=>x.level==="error")?.says??"")
    assert.ok(span && span[1]>1.96)
    assert.ok(Math.abs(span[1]*rate-Math.round(span[1]*rate))<=rate*.00051)
    assert.ok(!editPoints({...c,to:c.from+Math.round(span[1]*rate)},rate,line,wave).some(x=>x.level==="error"))
  }
})
