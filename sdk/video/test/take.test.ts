// take(): a clip's edges moved to where the render check passes them, its length from the same edges, its words with it.
// The fixture is the first 12 s of a real street interview, its words swapped for others with the same times: its Whisper times and the places `raea check TAKE -o
// T.points.json` found for it on a box (12-09).
import { expect, test } from "bun:test"
import fx from "./fixtures/take-interview.json"
import { cutLine, tailOpen } from "../src/heard"
import { dropped, place, roughPlaces, takes } from "../src/take"

const T = "Interview2"
const take = takes({ [T]: { src: "footage/Interview2.mp4", words: fx.words } }, { [T]: fx.points })

test("typed seconds inside a word move to the nearest frame the check passes", () => {
  // 8.0 s is inside "knows" (7.88-8.16): the nearest clean end is 7.867 s (frame 236), before it (tight: false keeps
  // the clip as said, so its edges are the typed seconds' own)
  const c = take(T, 3.5, 8.0, { tight: false, lines: false })
  expect(c.startFrom).toBe(105)
  expect(c.endAt).toBe(236)
  expect(c.frames).toBe(c.endAt - c.startFrom)
  expect(c.rough).toBe(false)
  for (const [s, side] of [[c.startFrom, "in"], [c.endAt, "out"]] as const)
    expect(fx.points[side].some(([a, b]) => s / 30 >= a - 1 / 60 && s / 30 <= b + 1 / 60)).toBe(true)
})

test("a line given by its words keeps its first and last words whole", () => {
  const c = take(T, "we're asking", "each question", { lines: false })
  // "We're" starts at 5.8 s: the start stays at or before it; "question." ends at 8.68 s: the end moves on to 8.767 s
  expect(c.startFrom).toBe(174)
  expect(c.endAt).toBe(263)
  // the clean end after "question." lies past "Can", whose transcript time overlaps it: the clip's words say so
  expect(c.words.map((w) => w.text).join(" ")).toBe("We're asking how fast these two friends answer each question. Can")
  expect(c.words[0].from).toBe(0)
  for (const w of c.words) {
    expect(w.from).toBeGreaterThanOrEqual(0)
    expect(w.to).toBeLessThanOrEqual(c.frames)
  }
})

test("the words come with the clip, in its own frames, the overlapping ones too", () => {
  // nothing clean starts between "each question." and "Can" (two people over each other): the start keeps "Can" whole
  const c = take(T, "can you both say", "you answer each question", { lines: false })
  const text = c.words.map((w) => w.text).join(" ")
  expect(text).toContain("Can you both say you answer each question")
  const first = fx.words.find((w) => w.text === "Can")!
  const d = c.words.find((w) => w.text === "Can")!
  expect(d.from).toBe(Math.round((first.start_ms / 1000) * 30) - c.startFrom)
})

test("a line's edge with no clean place outside it is refused, never moved in over its word", () => {
  // "fast?" ends at 10.46 s and the answer runs straight on until 11.6 s
  expect(() => take(T, "can you both say", "really fast")).toThrow(/no clean place to end at or after "really fast" \(10.46 s\).*the nearest: 9.82 or 11.60 s/)
})

test("an edge with no clean place in reach is refused, naming the nearest", () => {
  const far = takes({ [T]: { src: "x.mp4", words: fx.words, points: { in: [[0, 0.02]], out: [[11.96, 11.98]] } } })
  expect(() => far(T, 5, 11.9)).toThrow(/no clean place to start within 0.8 s of 5.00 s; the nearest: 0.02 s/)
})

test("an unknown take or a phrase never said is refused, saying what there is", () => {
  expect(() => take("Interview9", 1, 2)).toThrow(/no take of that name; the takes are Interview2/)
  expect(() => take(T, "the moon landing", "each question")).toThrow(/never said in Interview2/)
  expect(() => take(T, 8, 3)).toThrow(/ends .* before it starts/)
})

test("a take with no points is cut off its words alone, and says so", () => {
  const rough = takes({ [T]: { src: "x.mp4", words: fx.words } })
  const c = rough(T, "we're asking", "each question", { lines: false })
  expect(c.rough).toBe(true)
  // never inside a word, and its tail a little past the last word's end
  for (const w of fx.words) {
    expect(c.startFrom / 30 > w.start_ms / 1000 + 0.001 && c.startFrom / 30 < w.end_ms / 1000 - 0.001).toBe(false)
  }
  expect(c.endAt / 30).toBeGreaterThanOrEqual(8.68)
})

test("place: the nearest frame inside a range, on the asked side when one is in reach", () => {
  expect(place(1.0, [[0.5, 0.6], [1.3, 1.4]], 30, 0.8)).toBe(39)
  expect(place(1.0, [[0.5, 0.6], [1.3, 1.4]], 30, 0.8, -1)).toBe(18)
  expect(place(1.0, [[0.5, 0.6]], 30, 0.8, 1)).toBe(null)
  expect(place(1.0, [[3, 4]], 30, 0.8)).toBe(null)
  expect(roughPlaces([{ start: 1, end: 2 }, { start: 2.5, end: 3 }, { start: 3, end: 4 }, { start: 3.5, end: 5 }]).in).toEqual([[0, 0.95], [2.25, 2.45], [3, 3], [5.25, 1e6]])
})

test("a clip prefers a pause to two words touching, and keeps the transcript's order where voices overlap", () => {
  // two words touching at 6.2 s ([6.2, 6.22]) and a pause at 5.06-5.8: 5.9 s goes to the pause's end, not the touch
  const c = take(T, 5.9, 8.0, { lines: false })
  expect(c.startFrom).toBe(174)
  // the order the transcript gives, even where two voices' times interleave
  const t = takes({ X: { src: "x", words: [{ text: "one", start: 0.5, end: 1.4 }, { text: "two", start: 0.6, end: 0.9 }, { text: "three", start: 1.5, end: 1.8 }] } })
  expect(t("X", 0.2, 2.2).words.map((w) => w.text)).toEqual(["one", "two", "three"])
})

test("a word stretched over the silence after it is captioned for its first second", () => {
  const t = takes({ X: { src: "x", words: [{ text: "the", start: 0.5, end: 0.7 }, { text: "test.", start: 0.8, end: 5.2 }], points: { in: [[0, 0.4]], out: [[1.9, 2.1]] } } })
  const c = t("X", 0.2, 2.0)
  expect(c.words.map((w) => w.text)).toEqual(["the", "test."])
  expect(c.words[1].to).toBe(Math.round(1.8 * 30) - c.startFrom)
})

test("a tight clip trims its silent lead-in and cuts a long pause to a beat, each on a clean place", () => {
  // 3.5 s is 1.24 s of air before "Right." (4.74 s); "Right." ends 5.07 s and "We're" starts 5.8 s: 0.73 s of air
  const c = take(T, 3.5, 8.0, { lines: false })
  expect(c.parts.map((p) => [p.startFrom, p.endAt])).toEqual([[140, 156], [170, 236]])
  expect(c.frames).toBe(16 + 66)
  expect(c.startFrom).toBe(140)
  // every edge on a place the check passes
  for (const p of c.parts) {
    expect(fx.points.in.some(([a, b]) => p.startFrom / 30 >= a - 1 / 60 && p.startFrom / 30 <= b + 1 / 60)).toBe(true)
    expect(fx.points.out.some(([a, b]) => p.endAt / 30 >= a - 1 / 60 && p.endAt / 30 <= b + 1 / 60)).toBe(true)
  }
  // the words follow the parts: no gap between two of them over the beat (0.25 s) and a frame
  for (let i = 1; i < c.words.length; i++) expect(c.words[i].from - c.words[i - 1].to).toBeLessThanOrEqual(Math.ceil(0.25 * 30) + 1)
  expect(c.words.map((w) => w.text).join(" ")).toBe("Right. We're asking how fast these two friends")
})

test("tight: false plays the clip as it was said, in one part", () => {
  const c = take(T, 3.5, 8.0, { tight: false, lines: false })
  expect(c.parts).toEqual([{ startFrom: 105, endAt: 236, frames: 131, at: 0 }])
})

test("fillers and a repeated start come out where the places are clean", () => {
  const words = ["so", "this", "is", "this", "is", "Max.", "Um,", "she's", "great"].map((t, i) => ({ text: t, start: i * 0.5 + 0.2, end: i * 0.5 + 0.5 }))
  expect([...dropped(words)].sort()).toEqual([1, 2, 6])
  // "very very" can be meant: a one-word repeat comes out only when it's a short word (a stutter: "I I")
  expect([...dropped([{ text: "very" }, { text: "very" }, { text: "good" }])]).toEqual([])
  expect([...dropped([{ text: "I" }, { text: "I" }, { text: "think" }])]).toEqual([0])
  const c = takes({ G: { src: "g.mp4", words } })("G", 0, 4.9)
  expect(c.words.map((w) => w.text).join(" ")).toBe("so this is Max. she's great")
  expect(c.parts.length).toBe(3)
})

test("a repeat or filler with no clean boundary stays whole", () => {
  // 12-14, a street round: "this is this is Max" and "uh sounds great" were kept whole, the check finding no quiet
  // place inside a run of words to cut on
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  const words = [w("This", 1.0, 1.2), w("is", 1.2, 1.4), w("this", 1.4, 1.6), w("is", 1.6, 1.8), w("Max.", 1.8, 2.3), w("Uh", 3.0, 3.3), w("sounds", 3.3, 3.6), w("great.", 3.6, 4.0)]
  const quiet = { in: [[0, 0.95], [2.35, 2.95], [4.05, 9]], out: [[0, 0.95], [2.35, 2.95], [4.05, 9]] }
  const t = takes({ S: { src: "footage/S.mp4", words } }, { S: quiet })
  const said = (c: ReturnType<typeof t>) => c.words.map((x) => x.text).join(" ")
  expect(said(t("S", 0.9, 2.4))).toBe("This is this is Max.")
  expect(t("S", 0.9, 2.4).startFrom).toBe(27)
  expect(said(t("S", 2.4, 4.1))).toBe("Uh sounds great.")
  // tight: false keeps it as it was said
  expect(said(t("S", 0.9, 2.4, { tight: false }))).toBe("This is this is Max.")
})

test("typed seconds never lose a word they hold: a line run into another voice reaches past it, or is refused", () => {
  // 12-14, a street round: "She's a sassy lady." said straight into the host's "Hello", the nearest place inside the line
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  const words = [w("She's", 1.0, 1.2), w("a", 1.2, 1.3), w("sassy", 1.3, 1.7), w("lady.", 1.85, 2.1), w("Hello.", 2.1, 2.5), w("Hello.", 2.6, 3.0)]
  const said = (c: { words: { text: string }[] }) => c.words.map((x) => x.text).join(" ")
  const quiet = (out: number[][]) => takes({ S: { src: "footage/S.mp4", words } }, { S: { in: [[0, 0.95]], out } })
  expect(said(quiet([[0, 0.95], [1.72, 1.83], [3.05, 9]])("S", 0.9, 2.15))).toBe("She's a sassy lady. Hello. Hello.")
  expect(() => quiet([[0, 0.95], [1.72, 1.83]])("S", 0.9, 2.15)).toThrow(/keeps the words there whole/)
  // an edge that loses nothing it holds moves to the nearest place, as before
  expect(said(quiet([[0, 0.95], [1.72, 1.83], [3.05, 9]])("S", 0.9, 1.75))).toBe("She's a sassy")
})

test("an edge typed a word off a line moves to where the line ends or starts whole; with another voice over it, it's refused (B157)", () => {
  // B157, a street round: edges typed at "entire" | "year?" played "Oh my | year. | That sounds", the host's question
  // and the guest's answer each cut a word short
  const w = (text: string, start: number, end: number) => ({ text, start, end })
  const host = [w("It's", 1.0, 1.2), w("$149", 1.2, 1.8), w("for", 1.8, 1.95), w("the", 1.95, 2.05), w("entire", 2.05, 2.3), w("year?", 2.3, 2.6)]
  const guest = [w("That", 2.76, 3.08), w("sounds", 3.08, 3.4), w("surreal.", 3.52, 4.6), w("Would", 5.32, 5.72), w("love", 5.72, 5.96), w("that.", 5.96, 6.2)]
  // its places as raea check -o gives them: the quiet between lines, and two words touching at 2.3 s and 3.46 s
  const at = (...r: number[][]) => ({ in: r, out: r })
  const t = takes({ S: { src: "footage/S.mp4", words: [...host, ...guest], points: at([0, 0.5], [2.28, 2.32], [2.62, 2.74], [3.42, 3.5], [4.62, 5.3], [6.25, 9]) } })
  const said = (c: ReturnType<typeof t>) => c.words.map((x) => x.text).join(" ")
  // the end typed before "year?": the host's whole question
  const q = t("S", 0.9, 2.3)
  expect(said(q)).toBe("It's $149 for the entire year?")
  expect(q.endAt / 30).toBeGreaterThanOrEqual(2.6)
  expect(q.endAt / 30).toBeLessThanOrEqual(2.76)
  // the start typed on "year?" and the end before "surreal.": the guest's whole answer
  const a = t("S", 2.3, 3.45)
  expect(said(a)).toBe("That sounds surreal.")
  // what the sound rule reads as a cut line or a tail, take() never makes
  expect(cutLine([...host, ...guest], q.seconds[0], q.seconds[1])).toBe(null)
  expect(tailOpen([...host, ...guest], a.seconds[0], a.seconds[1])).toBe(null)
  // the guest's answer said over the question's last word, with no place between: no whole line in reach, refused
  const over = takes({ S: { src: "footage/S.mp4", words: [...host.slice(0, 5), w("year?", 2.3, 2.9), w("That", 2.5, 3.0), ...guest.slice(1)], points: at([0, 0.5], [2.28, 2.32], [3.42, 3.5], [4.62, 5.3], [6.25, 9]) } })
  expect(() => over("S", 0.9, 2.3)).toThrow(/end the line short on "entire".*another voice runs over it/)
  // lines: false keeps the edges where given, a fragment that is the beat
  expect(said(over("S", 0.9, 2.3, { lines: false }))).toBe("It's $149 for the entire")
  // the fixture's "each question. Can": the clean end lies past "Can", the next line's first word, and nothing ends the
  // line whole in reach, so a line given by its words that would play it is refused
  expect(() => take(T, "we're asking", "each question")).toThrow(/end the line short on "Can"/)
})

test("a long word before a filler plays in full even after its caption ends", () => {
  const words = [{ text: "Wait.", start: 0.9, end: 2.12 }, { text: "um", start: 2.12, end: 2.33 }]
  const points = { in: [[0, 0.8]], out: [[2.34, 3]] }
  const t = takes({ S: { src: "s.mp4", words, points } })
  for (const fps of [24, 30, 60]) {
    const c = t("S", 0.7, 2.38, { fps })
    expect(c.endAt / fps).toBeGreaterThanOrEqual(2.34)
    expect(c.words.map((w) => w.text)).toEqual(["Wait.", "um"])
    expect(c.words[0].to).toBe(Math.round(1.9 * fps) - c.startFrom)
  }
})

test("tightening cannot invent a cut inside speech or fall back from empty measurements", () => {
  const words = ["Try", "um", "again.", "Uh"].map((text, i) => ({ text, start: i * .25 + .4, end: i * .25 + .65 }))
  const clean = [[0, .35], [1.45, 2]]
  const take = takes({ s: { src: "talk.mp4", words, points: { in: clean, out: clean } } })
  const clip = take("s", .3, 1.5)
  expect(clip.parts.length).toBe(1)
  expect(clip.words.map(w => w.text)).toEqual(words.map(w => w.text))
  const empty = takes({ s: { src: "talk.mp4", words, points: { in: [], out: [] } } })
  expect(() => empty("s", .3, 1.5)).toThrow(/no clean/)
})
