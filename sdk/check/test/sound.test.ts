import { test } from "bun:test"
import assert from "node:assert/strict"
import type { Clip } from "../src/facts.ts"
import type { Levels } from "../src/media.ts"
import { balance, busOf, editPoints, fillers, joined, lineLevel, midLine, nearestGap, opensOnTail, seams, soundOf, type Heard } from "../src/packs/sound.ts"

test("the sound pack's measures", async () => {
  // the sound pack's measures, on made-up takes
  // 11-29 (client D): words cut in two at a clip's edge, a guest's line 15 dB under the host's, effects 18 dB under the voice

  const ok = (m: string) => console.log(`ok ${m}`)

  // a take: words at 1.00-1.40, 1.50-1.90 ("very" "loud") and 2.40-2.80 ("next"); speech at -20 dB, the street at -50
  const words = [
    { text: "very", start: 1.0, end: 1.4 },
    { text: "loud", start: 1.5, end: 1.9 },
    { text: "next", start: 2.4, end: 2.8 },
  ]
  const db: number[] = []
  for (let t = 0; t < 4; t += 0.01) db.push(words.some((w) => t >= w.start - 0.005 && t <= w.end + 0.005) ? -20 : -50)
  const take: Levels = { start: 0, db }
  const fps = 30
  const clip = (at: number, dur: number, extra: Partial<Clip> = {}): Clip => ({ key: "n1", from: 30, to: 30 + Math.round(dur * fps), src: "/w/work/media/raw/take.mov", at, gainDb: 0, bus: "voice", ...extra })

  // cut in the gaps: 0.90 to 2.10 (both edges in silence)
  assert.deepEqual(editPoints(clip(0.9, 1.2), fps, words, take), [])
  ok("a clip cut in the gaps around its words passes")

  // out at 1.70: inside "loud"
  const inWord = editPoints(clip(0.9, 0.8), fps, words, take)
  assert.equal(inWord.length, 1)
  assert.equal(inWord[0].kind, "edit-in-word")
  assert.match(inWord[0].says, /“loud”/)
  assert.match(inWord[0].says, /move it to 1\.4\d s/)
  ok("an out point inside a word is an error, with the gap before it to move to")
  // and it says how to test a new point without rendering: the take as the manifest names it, and the clip's own span
  assert.equal(inWord[0].fix, "test each new in and out before rendering again: raea check take.mov IN-OUT (seconds in the take, like 0.90-1.70; about 2 s, no render)")
  assert.match(editPoints(clip(0.9, 0.8, { src: "footage/take.mov" }), fps, words, take)[0].fix ?? "", /raea check footage\/take\.mov IN-OUT/)
  ok("a cut word's fix names raea check TAKE IN-OUT, with the take's path as the manifest gives it")

  // in at 1.01: a hair past the start of "very" (inside the 20 ms grace), so it's on sound, not inside the word
  const onSound = editPoints(clip(1.01, 1.0), fps, words, take)
  assert.equal(onSound[0]?.kind, "edit-on-sound", JSON.stringify(onSound))
  assert.match(onSound[0].says, /first sound/)
  assert.equal(onSound[0].level, "error")
  ok("an in point on a word's first sound is an error")

  // a loud sound 3 s from any word (a laugh, a door): a cut on it is no word cut, a warning for the ear (12-05, run 12)
  const noisy: number[] = db.map((x, i) => (i >= 340 && i < 360 ? -22 : x))
  const away = editPoints(clip(3.45, 0.4), fps, [{ text: "very", start: 0.1, end: 0.3 }], { start: 0, db: noisy })
  assert.ok(away.length >= 1 && away.every((x) => x.level === "warn"), JSON.stringify(away))
  ok("a cut on a sound far from any word is a warning, not a word cut")

  // an out point 70 ms after "next" ends, past 50 ms of street, 20 ms into a sound the transcript missed: the word is
  // whole (12-05, client D run 38, "$149." at 8.30 s and a cut at 8.37 s); the same cut where "next" runs on to it is a tail cut
  const after: number[] = db.map((x, i) => (i >= 285 && i < 300 ? -24 : x))
  const whole = editPoints(clip(1.95, 0.92), fps, words, { start: 0, db: after })
  assert.deepEqual(whole.map((x) => x.level), ["warn"], JSON.stringify(whole))
  assert.match(whole[0].says, /with a pause between it and “next”: the word is whole/)
  const runsOn: number[] = db.map((x, i) => (i >= 280 && i < 300 ? -24 : x))
  const tail = editPoints(clip(1.95, 0.92), fps, words, { start: 0, db: runsOn })
  assert.deepEqual(tail.map((x) => x.level), ["error"], JSON.stringify(tail))
  assert.match(tail[0].says, /the word's tail is cut/)
  ok("a cut on a sound past a pause after a whole word is a warning; on the word's own tail, an error")

  // 12-05, run 39: an in point 230 ms after "next" ends, past a pause, 30 ms into a sound the transcript missed: "next" is
  // whole, a warning (client D's 23.03 s, called "it."'s first sound cut)
  const missed: number[] = db.map((x, i) => (i >= 300 && i < 340 ? -22 : x))
  const fresh = editPoints(clip(3.03, 0.6), fps, words, { start: 0, db: missed })
  assert.deepEqual(fresh.map((x) => x.level), ["warn"], JSON.stringify(fresh))
  assert.match(fresh[0].says, /with a pause between it and “next”: the word is whole/)
  // two words the take runs straight on between (never quiet), 80 ms apart in the transcript: a cut between them is tight,
  // a warning (client B's "Everyone" / "is" at 16.90 s); where the take dips to quiet between them and the cut lands past
  // the dip on the next word's sound, the word's first sound is cut, an error (client D's "if" / "I" at 59.53 s)
  const pair = [{ text: "every", start: 1.0, end: 1.48 }, { text: "is", start: 1.56, end: 1.8 }]
  const runs: number[] = []
  for (let t = 0; t < 4; t += 0.01) runs.push(t >= 0.995 && t <= 1.805 ? (t > 1.475 && t < 1.555 ? -26 : -20) : -50)
  const tightCut = editPoints(clip(1.5, 0.6), fps, pair, { start: 0, db: runs })
  assert.deepEqual(tightCut.map((x) => x.level), ["warn"], JSON.stringify(tightCut))
  assert.match(tightCut[0].says, /between “every” and “is” with no pause: a tight cut/)
  const dipped = runs.map((x, i) => (i >= 149 && i <= 150 ? -45 : i >= 151 && i < 156 ? -20 : x))
  const onIs = editPoints(clip(1.53, 0.6), fps, pair, { start: 0, db: dipped })
  assert.deepEqual(onIs.map((x) => x.level), ["error"], JSON.stringify(onIs))
  assert.match(onIs[0].says, /“is”: the word's first sound is cut/)
  ok("a cut past a pause before an unheard sound is a warning; between words that run on, tight; past a dip, on the next word, an error")

  // "loud" and "next" run together with no pause: a cut on their boundary is tight (a warning), not a cut word
  const run = [{ text: "say", start: 1.0, end: 1.4 }, { text: "so", start: 1.42, end: 1.7 }, { text: "then", start: 1.72, end: 2.0 }]
  const runDb: number[] = []
  for (let t = 0; t < 4; t += 0.01) runDb.push(t >= 0.995 && t <= 2.005 ? -20 : -50)
  const tight = editPoints(clip(0.9, 0.81), fps, run, { start: 0, db: runDb })
  assert.deepEqual(tight.map((x) => [x.level, x.kind]), [["warn", "edit-on-sound"]], JSON.stringify(tight))
  assert.match(tight[0].says, /between “so” and “then”/)
  const cutSo = editPoints(clip(0.9, 0.65), fps, run, { start: 0, db: runDb })
  assert.equal(cutSo[0]?.level, "error")
  assert.match(cutSo[0].says, /no pause within 400 ms; the nearest boundary between words is 1\.71 s/)
  ok("a cut on the boundary of words that run together is a warning; inside one, the nearest boundary is said")

  // two voices over each other (round 42's client B, listed by speaker, not time): the middle of "Okay." and "Come" is
  // inside both, so it's never offered as a boundary; the nearest place no one speaks is, before "Cover"
  const two = [
    { text: "ears.", start: 26.28, end: 26.47 },
    { text: "Cover", start: 27.07, end: 27.26 },
    { text: "them.", start: 27.26, end: 28.03 },
    { text: "Okay.", start: 28.2, end: 28.86 },
    { text: "Come", start: 27.98, end: 28.6 },
    { text: "here.", start: 28.6, end: 29.18 },
    { text: "So", start: 28.7, end: 29.22 },
  ]
  const twoDb: number[] = []
  for (let t = 0; t < 31; t += 0.01) twoDb.push(t >= 26 && t <= 29.3 && !(t > 26.48 && t < 27.06) ? -20 : -50)
  assert.ok(!seams(two).some((x) => x.at > 27.98 && x.at < 28.86), JSON.stringify(seams(two)))
  const overlap = editPoints(clip(25.5, 2.6), fps, two, { start: 0, db: twoDb })
  assert.deepEqual(overlap.map((x) => [x.level, x.kind]), [["error", "edit-in-word"]], JSON.stringify(overlap))
  assert.match(overlap[0].says, /cuts “Come”.*two voices overlap here.*the nearest place no one speaks is 26\.77 s.*between “ears\.” and “Cover”/)
  ok("where two voices overlap, no boundary inside a word is offered, and the nearest place no one speaks is")

  // one voice's words timed 20 ms over each other (round 44's client D): their boundary is a boundary, and a cut on it
  // isn't a word cut in two
  const jit = [
    { text: "She's", start: 38.62, end: 38.88 },
    { text: "a", start: 38.88, end: 39.0 },
    { text: "sassy", start: 39.0, end: 39.28 },
    { text: "lady.", start: 39.28, end: 40.1 },
    { text: "Hello.", start: 40.08, end: 40.85 },
  ]
  assert.ok(seams(jit).some((x) => Math.abs(x.at - 40.09) < 0.005), JSON.stringify(seams(jit)))
  const jitDb: number[] = []
  for (let t = 0; t < 42; t += 0.01) jitDb.push(t >= 38.6 && t <= 40.85 ? -20 : -50)
  const onIt = editPoints(clip(37.5, 2.6), fps, jit, { start: 0, db: jitDb })
  assert.ok(!onIt.some((x) => x.kind === "edit-in-word"), JSON.stringify(onIt))
  ok("words timed a little over each other keep their boundary: a cut there is tight, not a word cut in two")

  assert.equal(nearestGap(take, 1.7, -20, words, -1, 1.0), 1.45)
  assert.equal(nearestGap({ start: 0, db: db.map(() => -20) }, 1.7, -20, [], -1, 0), null)
  ok("the nearest gap is found, and a take with none says so")

  // levels: three lines at -14, one guest at -29 (15 dB under: a guest's hook); an effect at -32; music at -50
  const line = (from: number, level: number, extra: Partial<Clip> = {}): Heard => ({ clip: { ...clip(1, 2), from, to: from + 60, ...extra }, kind: "voice", level })
  const heard: Heard[] = [
    line(0, -14),
    line(60, -29, { src: "/w/work/media/raw/guest.mov" }),
    line(120, -15),
    line(180, -13),
    { clip: { ...clip(0, 1), from: 90, to: 120, src: "/w/work/media/elevenlabs/sfx_pop.mp3", bus: "sfx", gainDb: -14 }, kind: "sfx", level: -32 },
    { clip: { ...clip(0, 20), from: 0, to: 600, src: "/w/work/media/elevenlabs/music.mp3", bus: "music", gainDb: -20 }, kind: "music", level: -50 },
  ]
  const b = balance(heard, fps)
  const quiet = b.find((x) => x.kind === "level")
  assert.equal(quiet?.level, "error")
  assert.match(quiet!.says, /guest\.mov/)
  assert.match(quiet!.says, /15 dB under/)
  assert.match(quiet!.says, /gainDb to 15\.0/)
  assert.equal(b.filter((x) => x.kind === "level").length, 1, "the lines within 4 dB of each other pass")
  const sfx = b.find((x) => x.kind === "effect-unheard")
  assert.equal(sfx, undefined)
  const quietCue=balance([...heard.slice(0,4),{...heard[4],level:-42}],30).find(x=>x.kind==="effect-unheard")
  assert.equal(quietCue?.level,"warn")
  assert.doesNotMatch(quietCue!.says,/gainDb/)
  assert.equal(b.find((x) => x.kind === "music")?.level, "warn")
  ok("a line 15 dB under the others is an error with the gain that evens it; a restrained effect is allowed; buried music is said")

  assert.equal(busOf({ ...clip(0, 1), bus: undefined, src: "/x/media/elevenlabs/sfx_tap.mp3" }), "sfx")
  assert.equal(busOf({ ...clip(0, 1), bus: undefined, src: "/x/media/raw/Interview1.MOV" }), "voice")
  assert.equal(busOf({ ...clip(0, 1), bus: "music", src: "/x/a.mp3" }), "music")
  ok("a clip's kind from its bus, or its file's name when it has none")

})

test("a voice clip, or a take named only by a farm cache's hash, that isn't here fails: its edit points went unchecked", async () => {
  const oid = "4defd638ad139af6bbbf5d33345677855654b568447a5c98b06dc5b876482035"
  const f = {
    manifest: { fps: 30, sounds: { clips: [{ src: `/__modal/volumes/vo-1/blobs/${oid}`, from: 0, to: 30, at: 2 }, { src: "media/raw/a1_hl1.mov", from: 30, to: 60, at: 5 }, { src: "media/music/bed.mp3", from: 0, to: 60, at: 0 }] } },
    take: () => null,
  } as never
  const { findings } = await soundOf(f)
  // in time order: the music bed (0 s) only warns; the hashed take (0 s) and the missing voice take (1 s) fail
  assert.deepEqual(findings.map((x) => [x.level, x.at]), [["error", 0], ["warn", 0], ["error", 1]])
  assert.match(findings[0].says, /^a take named only by its hash isn't on this machine/)
})

test("a keys pass's manifest (every frame keyed, none drawn) is a whole cut's edit, a 1-frame still's isn't (12-08, round 60)", async () => {
  const f = (m: object) => ({ manifest: { fps: 30, length: 300, sounds: { clips: [] }, ...m }, take: () => null }) as never
  const holds = async (m: object) => (await soundOf(f(m))).findings.some((x) => x.says.startsWith("its render manifest holds"))
  assert.equal(await holds({ keys: Array(300).fill("k") }), false)
  assert.equal(await holds({ frames: [{ frame: 0 }] }), true)
})

test("a word timed longer than a word runs is no word to cut in two (12-04, client E run 5: \"secret\" over 23.7 s)", () => {
  const words = [{ text: "secret", start: 1.0, end: 24.7 }]
  const db: number[] = []
  for (let t = 0; t < 30; t += 0.01) db.push(-50)
  const take: Levels = { start: 0, db }
  const clip: Clip = { key: "n1", from: 150, to: 300, src: "/w/work/media/raw/take.mov", at: 5, gainDb: 0, bus: "voice" }
  // a cut 4 s into the stretch, on quiet: nothing to say about a word
  assert.equal(editPoints(clip, 30, words, take).filter((f) => f.kind === "edit-in-word").length, 0)
})

test("a take that plays straight on across two clips is one clip: its seam is no edit point", () => {
  const take = "/w/footage/Acme_Interview.mp4"
  const a: Clip = { from: 76, to: 96, src: take, at: 53.7, gainDb: 5.5 }
  const b: Clip = { from: 96, to: 183, src: take, at: 54.3667, gainDb: 5.5 }
  assert.deepEqual(joined([b, a], 30), [{ ...a, to: 183, fadeOut: undefined }])
  // a real cut: the take jumps, or the level changes, or the two meet in a fade
  assert.equal(joined([a, { ...b, at: 92.9 }], 30).length, 2)
  assert.equal(joined([a, { ...b, gainDb: -1 }], 30).length, 2)
  assert.equal(joined([{ ...a, fadeOut: 0.2 }, b], 30).length, 2)
  assert.equal(joined([a, { ...b, src: "/w/footage/Other.mp4" }], 30).length, 2)
})

test("a line whose words a transcriber timed in the pause beside it is measured where it's said", () => {
  // 12-05, run 28: speech at -10 dB from 0.8 to 2.0 s, silence after; the words timed 2.0-3.0 s, in the silence
  const l: Levels = { start: 0, db: Array.from({ length: 400 }, (_, i) => (i >= 80 && i < 200 ? -10 : -60)) }
  const late = [{ text: "Santa", start: 2.0, end: 2.4 }, { text: "gift", start: 2.4, end: 3.0 }]
  assert.equal(lineLevel(l, 0, 4, late), -10)
  // a short word in a long quiet clip keeps its word's level
  const word = { start: 0, db: Array.from({ length: 400 }, (_, i) => (i >= 100 && i < 130 ? -12 : -60)) }
  assert.equal(lineLevel(word, 0, 4, [{ text: "yes", start: 1.0, end: 1.3 }]), -12)
})

test("a clip that ends mid-line, its speaker running straight on, is an error; one the cut comes back to is a tightened line", () => {
  // 12-13: "It's a hassle, so this is" then the host's ask, with "great." said 0.1 s after "is"
  const words = [
    { text: "It's", start: 10.0, end: 10.2 },
    { text: "a", start: 10.2, end: 10.3 },
    { text: "hassle,", start: 10.3, end: 10.8 },
    { text: "so", start: 10.9, end: 11.0 },
    { text: "this", start: 11.0, end: 11.2 },
    { text: "is", start: 11.2, end: 11.35 },
    { text: "great.", start: 11.45, end: 11.9 },
  ]
  const clip = { from: 300, to: 342, src: "footage/Interview2.mp4", at: 10.0 }
  const cta = { from: 342, to: 450, src: "footage/Hostline7.mp4", at: 3.5 }
  const f = midLine(clip, 30, words, cta)
  assert.equal(f?.level, "error")
  assert.match(f?.says ?? "", /"is" ends no sentence, and Interview2.mp4 runs straight on with "great\." 0\.10 s later/)
  // ending on "great." is a whole line; a cut that comes back to the take a beat later tightened it
  assert.equal(midLine({ ...clip, to: 360 }, 30, words, cta), null)
  assert.equal(midLine(clip, 30, words, { from: 342, to: 400, src: "footage/Interview2.mp4", at: 11.45 }), null)
  // a transcript with no sentence ends can't say where a line ends
  assert.equal(midLine(clip, 30, words.map((w) => ({ ...w, text: w.text.replace(".", "") })), cta), null)
})

test("a clip that opens on the tail of a sentence begun before it is an error; a sentence of its own, or a line tightened, is not (B145)", () => {
  const words = [["the", 174.5, 174.6], ["same", 174.6, 174.9], ["day.", 175.1, 175.4], ["Amazing.", 175.6, 176.1]].map(([text, start, end]) => ({ text: text as string, start: start as number, end: end as number }))
  const clip = { from: 660, to: 700, src: "footage/Interview2.mp4", at: 175.05 }
  assert.match(opensOnTail(clip, 30, words, undefined)?.says ?? "", /opens on “day\.”, the end of a sentence begun before it \(Interview2\.mp4 174\.60 s: “same day\.”\)/)
  for (const [c, ws, prev] of [[{ ...clip, at: 175.5 }, words, undefined], [clip, words, { ...clip, from: 600, to: 660, at: 172.5 }], [clip, words.map((w) => ({ ...w, text: w.text.replace("day", "Day") })), undefined]] as const) assert.equal(opensOnTail(c, 30, ws, prev), null)
})

test("a filler that plays in a voice clip is an error, and none once take() made it tight (B135: \"Uh, sounds great\")", () => {
  const words = [{ text: "free?", start: 99.276, end: 99.616 }, { text: "Uh,", start: 99.416, end: 100.356 }, { text: "sounds", start: 100.356, end: 100.656 }]
  const f = fillers({ from: 300, to: 364, src: "footage/Interview2.mp4", at: 99.0 }, 30, words)
  assert.deepEqual(f.map((x) => [x.level, x.kind]), [["error", "filler"]])
  assert.match(f[0].says, /“Uh,” is heard at 10\.42 s \(Interview2\.mp4 99\.42 s\): a filler/)
  assert.deepEqual(fillers({ from: 300, to: 324, src: "footage/Interview2.mp4", at: 100.35 }, 30, words), [])
})

test("an edge with no pause that plays a fragment of another sentence or a filler is an error; inside a line, a tight cut (B136)", () => {
  const words = [["cat", 2.68, 2.86], ["today.", 2.86, 3.58], ["Use", 3.58, 3.66], ["code", 3.66, 3.88], ["now", 3.88, 4.4]].map(([text, start, end]) => ({ text: text as string, start: start as number, end: end as number }))
  const take: Levels = { start: 0, db: Array.from({ length: 600 }, (_, i) => (i >= 260 && i <= 440 ? -20 : -50)) }
  const clip = (a: number, b: number) => ({ from: 0, to: Math.round((b - a) * 30), src: "footage/Hostline7.mp4", at: a })
  const kinds = (f: { level: string; kind: string }[]) => f.map((x) => [x.level, x.kind])
  const stray = editPoints(clip(3.58, 4.6), 30, words, take)
  assert.deepEqual(kinds(stray), [["error", "fragment"]])
  assert.match(stray[0].says, /a fragment of “today\.” \(the sentence before\) is heard as the clip starts/)
  assert.deepEqual(kinds(editPoints(clip(3.66, 4.6), 30, words, take)), [["warn", "edit-on-sound"]])
  assert.equal(editPoints(clip(3.58, 4.6), 30, words.map((w) => (w.text === "today." ? { ...w, text: "Um," } : w)), take)[0]?.kind, "fragment")
  const out = editPoints(clip(2.0, 3.58), 30, words, take)
  assert.deepEqual(kinds(out), [["error", "fragment"]])
  assert.match(out[0].says, /a fragment of “Use” \(the next sentence\) is heard as the clip ends/)
})

test("an accent cannot mask the quieter person speaking under it",()=>{
  const heard=(kind:Heard["kind"],from:number,level:number):Heard=>({
    kind,level,clip:{src:kind+".wav",bus:kind,at:0,from,to:from+(kind==="sfx"?5:30)}
  })
  const lines=[heard("voice",0,-12),heard("voice",30,-16),heard("voice",60,-12)]
  const testMix=(accent:Heard)=>balance([...lines,accent],30).filter(x=>x.level==="error")
  assert.equal(testMix(heard("sfx",35,-14)).length,1)
  assert.equal(testMix(heard("sfx",35,-21)).length,0)
  assert.equal(testMix(heard("sfx",100,-14)).length,0)
  assert.equal(testMix(heard("music",0,-12)).length,1)
  const click=heard("music",0,-40)
  click.clip={...click.clip,src:"location.wav",to:15,bus:undefined}
  assert.equal(balance([...lines,click],30).filter(x=>x.kind==="music").length,0)
})

test("an empty or silent music file cannot qualify as an audible bed",async()=>{
  for(const db of [[],Array(100).fill(-100)]){
    const m={sounds:{fps:30,clips:[{src:"bed.wav",bus:"music",at:0,from:0,to:30}]}}
    const result=await soundOf({manifest:m,take:(s:string)=>s,levels:()=>({start:0,db})} as never)
    assert.ok(result.findings.some(x=>x.level==="error" && x.says.includes("bed.wav")))
  }
})

test("flag sharp attacks in the backing track or cues without raising quiet accents",async()=>{
  const result=async(bus:string,peaks:number[],high:number,rest=-60)=>{
    const db=Array(500).fill(-26),highDb=Array(500).fill(rest)
    for (const i of peaks){db[i]=-15;highDb[i]=high}
    const m={sounds:{fps:30,clips:[{src:"asset.wav",bus,at:0,from:0,to:150}]}}
    const r=await soundOf({manifest:m,take:(s:string)=>s,levels:()=>({start:0,db,highDb})} as never)
    return r.findings.filter(x=>x.kind==="harsh")
  }
  const beats=[59,174,290,405]
  assert.equal((await result("music",beats,-21))[0]?.at,.59)
  assert.equal((await result("music",[59],-21)).length,0)
  assert.equal((await result("music",beats,-46)).length,0)
  assert.equal((await result("music",beats,-21,-25)).length,0)
  assert.equal((await result("sfx",[13],-21)).length,1)
})
