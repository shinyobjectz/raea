import { placedWords } from "../src/dialogue.ts"
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { onMachine } from "../src/facts.ts"
import { captionsOf, compare, fit, lead, letters, uncaptioned } from "../src/packs/captions.ts"
import { digitsIn } from "../src/packs/numbers.ts"
import { voice } from "../src/packs/voice.ts"

// what the reader saw, two frames a second: phrase captions in one row (y 120 of 960), as client E's cut 1 had them
const w = (text: string, start: number, end: number) => ({ text, start, end })
const said = "Everyone has a fake I love it face when they get a bad gift. How bad is yours? Thanks. Oh my, like how did you know? Now I know for sure, okay, this is what they wanted, and everyone's happy."
  .split(" ").map((t, i) => w(t, 0.2 + i * 0.3, 0.45 + i * 0.3))
const at = (t: number) => said.find((x) => x.start <= t && x.end >= t)
const shownLines: [number, number, string][] = [
  [0.1, 1.4, "Everyone has a fake"], [1.4, 2.6, "'I love it' face"], [2.6, 3.8, "for a bad gift."], [3.8, 5.0, "How bad is yours?"],
  [5.0, 5.9, "Oh, thanks!"], [5.9, 7.1, "Oh my god,"], [7.1, 8.6, "like, how did you know?"], [8.6, 9.6, "Now I know for sure"],
  [9.6, 11.4, "what they wanted,"], [11.4, 12.6, "and everyone's happy."],
]
const frames = Array.from({ length: 27 }, (_, i) => {
  const t = i / 2
  const l = shownLines.find(([a, b]) => t >= a && t < b)
  return { h: 960, lines: l ? [[60, 110, 420, 26, l[2], 0.95] as [number, number, number, number, string, number]] : [] }
})

test("a caption is fitted to the stretch of speech it says", () => {
  expect(fit("forabadgift", letters("when they get a bad gift")).dist).toBe(3)
  // a badge in capitals that echoes the line ("BODY BUTTER · UP TO 96") is held to the stricter fit (0.3), and misses it
  expect(fit("bodybutterupto96", letters("body butter delivers up to 96 hours")).dist / 16).toBeGreaterThan(0.3)
})

test("captions that change or drop words are found; the same words pass", () => {
  void at
  const shown = captionsOf(frames, 2, said)
  expect(shown.length).toBeGreaterThanOrEqual(8)
  const f = compare(shown, said)
  // "for" stands in for "get", "god" was never said
  expect(f.some((x) => x.kind === "shown" && x.says.includes("god"))).toBe(true)
  // "when they" (before "get"), and "okay, this is" between captioned words, are dropped
  expect(f.some((x) => x.kind === "dropped" && x.level === "error" && x.says.includes("okay, this is"))).toBe(true)
  // captions that say exactly what's said find nothing
  const exact = said.reduce<[number, number, string][]>((a, x, i) => (i % 4 === 0 ? [...a, [x.start, said[Math.min(i + 3, said.length - 1)].end, said.slice(i, i + 4).map((y) => y.text).join(" ")]] : a), [])
  const fr2 = Array.from({ length: 27 }, (_, i) => {
    const t = i / 2
    const l = exact.find(([a, b]) => t >= a && t < b)
    return { h: 960, lines: l ? [[60, 110, 420, 26, l[2], 0.95] as [number, number, number, number, string, number]] : [] }
  })
  expect(compare(captionsOf(fr2, 2, said), said).filter((x) => x.level === "error")).toEqual([])
})

test("a caption stays up through frames an end card fills: a busy frame ends no caption already showing", () => {
  // 12-08, round 73's client D: "code SAVE60 for" went up at 36.4 s and the end card's lines came at 36.8 while it was still
  // up; every frame of more than BUSY lines was dropped, the caption read as ending at 36.8, and "for" (said at 37.3)
  // was called shown but never said: a false ERROR that sent a delivered cut back for a 4-minute fix pass
  const words = "okay so here is what you need to know about this offer because it is a good one and here is the deal you get the code today and the code works for sixty days".split(" ").map((t, i) => w(t, 0.2 + i * 0.3, 0.45 + i * 0.3))
  const caps: [number, number, string][] = words.reduce<[number, number, string][]>((a, x, i) => (i % 4 === 0 ? [...a, [x.start, words[Math.min(i + 3, words.length - 1)].end, words.slice(i, i + 4).map((y) => y.text).join(" ")]] : a), [])
  const last = caps.at(-1)!
  const card = (t: number) => (t >= last[0] + 0.4 ? ["Go to the site", "Code FALL60", "60 off your first year", "Free delivery"].map((x, k) => [60, 500 + k * 60, 420, 26, x, 0.95] as [number, number, number, number, string, number]) : [])
  const fps = 30
  const fr = Array.from({ length: Math.ceil((last[1] + 0.5) * fps) }, (_, i) => {
    const t = i / fps
    const l = caps.find(([a, b]) => t >= a && t < b)
    return { h: 960, lines: [...card(t), ...(l ? [[60, 110, 420, 26, l[2], 0.95] as [number, number, number, number, string, number]] : [])] }
  })
  const shown = captionsOf(fr, fps, words)
  // the last caption is held for as long as it's up, card or no card
  expect(shown.at(-1)?.text).toBe(last[2])
  expect(shown.at(-1)!.to).toBeGreaterThan(last[1] - 0.1)
  expect(compare(shown, words).filter((x) => x.level === "error")).toEqual([])
  // and a line that only shows up inside the card's frames still isn't a caption
  const fr3 = fr.map((f, i) => (i / fps >= last[0] + 0.5 ? { ...f, lines: [...f.lines, [60, 300, 420, 26, "Limited time only", 0.95] as [number, number, number, number, string, number]] } : f))
  expect(captionsOf(fr3, fps, words).some((x) => x.text === "Limited time only")).toBe(false)
})

test("hook text alone isn't a caption track", () => {
  const hook = Array.from({ length: 27 }, (_, i) => ({ h: 960, lines: i < 6 ? [[60, 110, 420, 26, "Everyone has a fake 'I love it' face", 0.95] as [number, number, number, number, string, number]] : [] }))
  expect(captionsOf(hook, 2, said)).toEqual([])
})

test("the voice pack: dialogue on top of the mix, every line even", () => {
  const words = Array.from({ length: 25 }, (_, i) => w("word", 0.2 + i * 0.8, 0.5 + i * 0.8))
  // speech at -20 dB, the bed between words at -40: 20 dB on top, nothing found
  const level = (bed: number, quietFrom = 99) => Array.from({ length: 2100 }, (_, f) => {
    const t = f / 100
    const inWord = words.some((x) => t >= x.start && t < x.end)
    return inWord ? (t >= quietFrom ? -29 : -20) : bed
  })
  expect(voice(level(-40), words)).toEqual([])
  // the bed at -24 between words: 4 dB on top, buried
  expect(voice(level(-24), words).some((x) => x.kind === "buried" && x.level === "error")).toBe(true)
  // a line 9 dB quieter than the rest (words 15 on are one line with no gap > 0.7 s: all of them here, so split a line)
  const two = [...words.slice(0, 20), ...words.slice(20).map((x) => ({ ...x, start: x.start + 1, end: x.end + 1 }))]
  const lv = Array.from({ length: 2300 }, (_, f) => {
    const t = f / 100
    const x = two.find((y) => t >= y.start && t < y.end)
    return x ? (two.indexOf(x) >= 20 ? -29 : -20) : -45
  })
  const third = [...two, ...words.slice(0, 10).map((x) => ({ ...x, start: x.start + 23, end: x.end + 23 }))]
  const lv3 = [...lv, ...Array.from({ length: 600 }, (_, f) => (third.slice(40).some((y) => (2300 + f) / 100 >= y.start && (2300 + f) / 100 < y.end) ? -20 : -45))]
  expect(voice(lv3, third).some((x) => x.kind === "quiet" && x.level === "error")).toBe(true)
})

test("captions are a must: a cut that talks with only a text hook up fails, a bare stretch fails, captioned talking passes", () => {
  // client E's 2 AM cut: a text hook over the open, no captions after it
  const hook = Array.from({ length: 27 }, (_, i) => ({ h: 960, lines: i < 6 ? [[60, 110, 420, 26, "POV: it's 2 AM and you're still guessing gifts", 0.95] as [number, number, number, number, string, number]] : [] }))
  const none = uncaptioned(captionsOf(hook, 2, said), said)
  expect(none.map((x) => [x.kind, x.level])).toEqual([["uncaptioned", "error"]])
  expect(none[0].says).toMatch(/^no captions over the talking/)
  // a track with gaps: captioned to 7 s, then 5 s bare (an error); a 2 s gap earlier is about a second once the caption
  // around it counts its own words' edges, under the warning
  const track = shownLines.filter(([a]) => a < 7.1 && (a < 3.8 || a >= 5.9)).map(([from, to, text]) => ({ text, key: letters(text), from, to, y: 0.12 }))
  const bare = uncaptioned(track, said)
  expect(bare.map((x) => [x.level, Math.floor(x.at)])).toEqual([["error", 7]])
  // every line captioned (and a hook beside them is fine): nothing
  expect(uncaptioned(captionsOf(frames, 2, said), said)).toEqual([])
  // a hook alone over the opening, captions after it (the brief's "never both" as one frame): nothing
  const hookThenCaps = frames.map((f, i) => (i / 2 < 2.6 ? { h: 960, lines: [[60, 300, 420, 26, "POV: the gift you pretend to love", 0.95] as [number, number, number, number, string, number]] } : f))
  const hookUp = (t: number) => t < 2.6
  expect(uncaptioned(captionsOf(hookThenCaps, 2, said), said, hookUp)).toEqual([])
  // text up all through doesn't stand in for captions after the opening
  expect(uncaptioned(track, said, () => true).map((x) => x.level)).toEqual(["error"])
  // the bare stretch said on an end card the render drew (12-05, run 28's client E): the card says it, nothing more
  const card = new Set(said.filter((w) => w.start >= 7).map((w) => w.text))
  expect(uncaptioned(track, said, () => false, (w) => card.has(w.text))).toEqual([])
  // a cut with hardly any talking needs none
  expect(uncaptioned([], said.slice(0, 4))).toEqual([])
})

test("a caption the takes' own words say passes, though a second hearing of the export wrote it otherwise (12-05, run 11)", () => {
  const shown = captionsOf(frames, 2, said)
  // the export heard again has no "god" after "my,"; the take's own words, placed where the edit plays them, do
  const placed = said.map((x) => (x.text === "my," ? { ...x, text: "my, god" } : x))
  expect(compare(shown, said).some((x) => x.kind === "shown" && x.says.includes("god"))).toBe(true)
  expect(compare(shown, said, placed).some((x) => x.kind === "shown" && x.says.includes("god"))).toBe(false)
  // a word in neither is still found
  expect(compare(shown, said, said).some((x) => x.kind === "shown" && x.says.includes("god"))).toBe(true)
})

test("words said but uncaptioned that the take's own words have captioned are a second hearing's, not a fault (12-05, run 11)", () => {
  const shown = captionsOf(frames, 2, said)
  // the export heard again inserts words where the take's own words, which the captions follow, have none
  const again = said.flatMap((x) => (x.text === "know?" ? [x, { ...x, text: "sleep with Paul", start: x.end + 0.01, end: x.end + 0.2 }] : [x]))
  expect(compare(shown, said, said).filter((x) => x.kind === "dropped" && x.says.includes("okay, this is")).length).toBe(1)
  // "okay, this is" is in the take's words too: still a fault
  expect(compare(shown, again, said).some((x) => x.kind === "dropped" && x.says.includes("okay, this is"))).toBe(true)
})

// 12-08, round 69: a take's words where the edit plays them, on the cut's clock: a clip's at is seconds into its take,
// its from and to frames of the cut; and a farm's manifest names the take from inside its job's folder
test("placedWords puts a take's words where the cut plays them, the take named as a farm names it", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "raea-placed-"))
  mkdirSync(path.join(root, "footage"))
  writeFileSync(path.join(root, "footage", "T.mp4"), "")
  const take = [w("great.", 10.0, 10.4), w("It's", 10.5, 10.8), w("hard", 10.8, 11.2), w("getting", 11.2, 11.6), w("late", 14.0, 14.4)]
  // the cut's frames 220 to 307 (7.33 to 10.23 s) play the take from 10.0 s
  const clips = [{ src: "work/footage/T.mp4", at: 10.0, from: 220, to: 307 }]
  const f = {
    manifest: { fps: 30, sounds: { fps: 30, clips } },
    take: (src: string) => onMachine(src, [root]),
    takeWords: async () => take,
  }
  const got = await placedWords(f as never)
  expect(got.map((x) => x.text)).toEqual(["great.", "It's", "hard", "getting"])
  expect(got[1].start).toBeCloseTo(10.5 - 10.0 + 220 / 30, 5)
  // so a second hearing that wrote "It's" as "Is she" doesn't make "It's" a word that wasn't said
  const t = got[1].start
  const heard = [w("Is", t + 0.4, t + 0.6), w("she", t + 0.6, t + 0.8), w("hard", t + 0.9, t + 1.2), w("getting", t + 1.3, t + 1.6)]
  const shown = [{ text: "It's hard getting", key: letters("It's hard getting"), from: t, to: t + 1.4, y: 0.8 }]
  expect(compare(shown as never, heard, got).filter((x) => x.kind === "shown")).toEqual([])
  expect(compare(shown as never, heard, []).filter((x) => x.kind === "shown").length).toBeGreaterThan(0)
  rmSync(root, { recursive: true, force: true })
})

test("onMachine reads a farm's take under the project however the farm named it", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "raea-onmachine-"))
  mkdirSync(path.join(root, "footage"))
  writeFileSync(path.join(root, "footage", "T.mp4"), "")
  const want = path.join(root, "footage", "T.mp4")
  for (const src of ["work/footage/T.mp4", "/work/footage/T.mp4", "/farm/jobs/j1/work/footage/T.mp4", "/tmp/raea-jobs/j1/work/footage/T.mp4", "footage/T.mp4"]) expect(onMachine(src, [root])).toBe(want)
  expect(onMachine("work/footage/none.mp4", [root])).toBeNull()
  // the farm's cache copy, as a manifest made with its check off kept it: the project's take by its name
  const hash = "5c6e5e9d71719561f9719e00aff466c2232a5c5bf127bc57203a3a574d694d0c"
  expect(onMachine(`/__modal/volumes/vo-x/jobs/j2/named/${hash}/T.mp4`, [root])).toBe(want)
  expect(onMachine(`/__modal/volumes/vo-x/jobs/j2/named/${hash}/none.mp4`, [root])).toBeNull()
  rmSync(root, { recursive: true, force: true })
})

test("a caption word the takes say right there passes where two voices overlap and their words come out of order (12-08, client B)", () => {
  const shown = [{ text: "For years. Yeah.", key: letters("For years. Yeah."), from: 16.6, to: 17.6, y: 0.7 }]
  // the export heard one voice; the takes' words, placed, overlap: "years." under the other voice's "For years. Yeah."
  const heard = [w("years.", 16.2, 17.0), w("Yeah.", 16.7, 17.6)]
  const placed = [w("years.", 16.2, 17.0), w("Yeah.", 16.68, 17.6), w("For", 16.7, 16.87), w("years.", 16.87, 17.04)]
  expect(compare(shown, heard).some((x) => x.kind === "shown" && x.level === "error")).toBe(true)
  expect(compare(shown, heard, placed).some((x) => x.kind === "shown" && x.level === "error")).toBe(false)
  // a word the takes don't say there is still found
  const typed = [{ text: "Four years. Yeah.", key: letters("Four years. Yeah."), from: 16.6, to: 17.6, y: 0.7 }]
  expect(compare(typed, heard, placed).some((x) => x.kind === "shown" && x.says.includes("four"))).toBe(true)
})

test("a caption gone before its words are said is early, said with when, never as letters not said (12-09, round 108)", () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  const heard = [w("in", 28.7, 28.86), w("between.", 28.88, 29.3), w("Code", 29.34, 29.54), w("SAVE60", 29.54, 30.1), w("for", 30.18, 30.6), w("$60", 30.67, 31.1), w("off", 31.16, 31.5)]
  const text = "code SAVE60 for $60"
  const f = compare([{ text, key: letters(digitsIn(text)), from: 29.2, to: 30.0, y: 0.7 }], heard).filter((x) => x.kind === "shown")
  expect(f.map((x) => x.says)).toEqual([`the caption "code SAVE60 for $60" at 29.2 s is gone at 30.0 s before all its words are said: “for 60 dollars” come at 30.2 s. Keep each caption up until its last word is said (a card or end card that cuts in while someone speaks takes their words off with it)`])
  expect(f[0].level).toBe("error")
})

test("captions that come up before their words are said say the cut's lead, not one caption to hold (12-09, round 111)", () => {
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  // client B's texthook: the export's words, and the captions as its manifest showed them
  const heard = [w("couple", 19.5, 19.74), w("this", 19.74, 20.0), w("knows", 20.38, 20.6), w("each", 20.62, 20.84), w("other", 20.86, 21.02), w("very", 21.04, 21.3), w("well!", 21.6, 22.0), w("Ding,", 22.22, 22.44), w("ding,", 22.46, 22.68), w("ding!", 22.7, 22.88), w("Easy,", 22.9, 23.2), w("easy", 23.24, 23.5), w("one.", 23.52, 23.9)]
  const cap = (text: string, from: number, to: number) => ({ text, key: letters(text), from, to, y: 0.7 })
  const shown = [cap("couple knows each", 19.0, 20.67), cap("other very well!", 20.67, 21.03), cap("Ding, ding, ding!", 21.03, 22.03), cap("Easy, easy one.", 22.03, 23.4)]
  expect(lead(shown, heard)).toBeGreaterThan(0.5)
  const f = compare(shown, heard).filter((x) => x.kind === "shown" && x.says.includes("before all its words are said"))
  expect(f.length).toBeGreaterThan(0)
  expect(f[0].says).toContain("this cut's captions come up about")
  // captions on their words: no lead
  expect(lead([cap("other very well!", 20.86, 22.2), cap("Ding, ding, ding!", 22.22, 22.9), cap("Easy, easy one.", 22.9, 23.9)], heard)).toBe(0)
})
