// pace.ts on made-up words and levels: a short run between two long pauses joins a neighbour; level evening measures
// only clips with a second of speech and gives a short clip its own take's gain
import { expect, test } from "bun:test";
import { evenLevels, linesIn, pace, unsqueezed, type Levels } from "../src/pace";
import { heldTo, verifySpans } from "../src/cutplan";
import { checked } from "../../../sdk/check/src/points";
import { settled } from "../../../sdk/video/src/heard";

/** levels at 10 ms: speech (-20 dB) inside each word, quiet (-70 dB) elsewhere, over `seconds` */
function levels(ws: { from: number; to: number }[], seconds: number): Levels {
  const db = Array.from({ length: Math.round(seconds * 100) }, (_, i) => (ws.some((w) => i / 100 >= w.from && i / 100 < w.to) ? -20 : -70));
  return { start: 0, db };
}

test("a word alone between two long pauses joins a neighbour instead of flicking by", () => {
  const ws = [
    { text: "Sounds", from: 0.5, to: 0.9 },
    { text: "great.", from: 0.95, to: 1.4 },
    // 0.7 s pause
    { text: "Available", from: 2.1, to: 2.55 },
    // 0.6 s pause
    { text: "times", from: 3.15, to: 3.5 },
    { text: "the", from: 3.55, to: 3.7 },
    { text: "same", from: 3.75, to: 4.0 },
    { text: "day.", from: 4.05, to: 4.5 },
  ];
  const { pieces, trims } = pace(ws, levels(ws, 6), [[0, 6]], { hook: 0 });
  expect(pieces.length).toBe(2);
  for (const p of pieces) expect(ws[p.words[1]].to - ws[p.words[0]].from).toBeGreaterThanOrEqual(0.8);
  // the shorter pause (after "Available") is the one kept; the longer one is still cut
  expect(pieces[1].words[0]).toBe(2);
  expect(trims.filter((t) => t.kind === "pause").length).toBe(1);
});

test("a clip too short to measure takes its own take's gain, and gain stays within 9 dB", () => {
  const clips = [
    { take: "A", file: "A.mp4", from: 0, to: 3, line: "a" },
    { take: "A", file: "A.mp4", from: 4, to: 4.5, line: "b" },
    { take: "B", file: "B.mp4", from: 0, to: 3, line: "c" },
    { take: "C", file: "C.mp4", from: 0, to: 3, line: "d" },
  ];
  const lv: Record<string, { db: number; seconds: number }> = { a: { db: -30, seconds: 2.5 }, b: { db: -45, seconds: 0.4 }, c: { db: -18, seconds: 2.5 }, d: { db: -18, seconds: 2.5 } };
  const out = evenLevels(clips, (c) => lv[c.line]);
  expect(out[0].gainDb).toBe(9);
  expect(out[1].gainDb).toBe(9);
  expect(out[2].gainDb).toBeUndefined();
});

test("a line stopping mid-sentence with no pause runs on to its sentence's end; a tight seam never crosses a word", () => {
  const ws = [
    { text: "get", from: 0.5, to: 0.66 },
    { text: "them", from: 0.66, to: 0.82 },
    { text: "delivered", from: 0.82, to: 1.06 },
    { text: "for", from: 1.06, to: 1.22 },
    { text: "free?", from: 1.22, to: 1.46 },
    // a pause, then the next sentence
    { text: "Uh", from: 2.0, to: 2.3 },
    { text: "sounds", from: 2.3, to: 2.6 },
  ];
  // the sound of "for" starts 60 ms after its transcript time, so halfway between the sounds would be inside it
  const l = levels([{ from: 0.5, to: 1.06 }, { from: 1.12, to: 1.46 }, { from: 2.0, to: 2.6 }], 3.5);
  const { pieces } = pace(ws, l, [[0, 2]], { hook: 0 });
  expect(pieces.length).toBe(1);
  expect(pieces[0].words).toEqual([0, 4]);
  expect(pieces[0].to).toBeGreaterThanOrEqual(1.46);
  // a line ending where the sentence goes on for more than three words is cut at the boundary, not inside the next word
  const long = [...ws.slice(0, 3), { text: "for", from: 1.06, to: 1.22 }, { text: "all", from: 1.22, to: 1.4 }, { text: "your", from: 1.4, to: 1.55 }, { text: "pets", from: 1.55, to: 1.8 }, { text: "today.", from: 1.8, to: 2.2 }];
  const l2 = levels([{ from: 0.5, to: 1.06 }, { from: 1.12, to: 2.2 }], 3);
  const r = pace(long, l2, [[0, 2]], { hook: 0 });
  expect(r.pieces[0].to).toBeLessThanOrEqual(1.06 + 1 / 30);
});

test("a phrase a transcriber heard twice and squeezed into one instant is dropped, and the line is found where it was said", () => {
  // 12-05, run 28: "Sign up for the news, sign up for the newsletter", with "up for the news sign" all at 10.32-10.34 s
  const w = (text: string, a: number, b: number) => ({ text, from: a / 1000, to: b / 1000 });
  const heard = [w("for", 9280, 9360), w("the", 9360, 9440), w("newsletter.", 9440, 9460), w("Sign", 10080, 10320), w("up", 10320, 10340), w("for", 10320, 10340), w("the", 10320, 10340), w("news", 10320, 10340), w("sign", 10320, 10340), w("up", 10320, 10400), w("for", 10400, 10560), w("the", 10560, 10640), w("newsletter", 10640, 10960)];
  const ws = unsqueezed(heard);
  expect(ws.map((x) => x.text).join(" ")).toBe("for the newsletter. Sign up for the newsletter");
  const { spans } = linesIn(ws, ["sign up for the newsletter"]);
  expect(ws[spans[0][0]].from).toBe(10.08);
  // two short words together are speech, kept
  expect(unsqueezed([w("a", 0, 20), w("cat", 20, 40), w("sat", 300, 500)]).length).toBe(3);
});

test("a line whose last word the transcript runs on over the next is cut where raea check passes it", () => {
  // "lots." is said by 1.90 s and timed to 2.40, over "Then" from 2.10: timed so, `raea cut` ended the clip inside it
  const raw = ([["we", 1.0, 1.3], ["paid", 1.3, 1.6], ["lots.", 1.6, 2.4], ["Then", 2.1, 2.4], ["what?", 2.4, 2.8]] as const).map(([text, start, end]) => ({ text, start, end }));
  const l = levels([{ from: 1.0, to: 1.9 }, { from: 2.1, to: 2.8 }], 4);
  const cut = (ws: typeof raw) => pace(ws.map((w) => ({ text: w.text, from: w.start, to: w.end })), l, [[0, 2]], { hook: 0 }).pieces;
  expect(checked(cut(raw), "take.mp4", raw, l)[0][2]).not.toBe("clean");
  const held = settled(raw, () => l);
  expect(heldTo(cut(held), "take.mp4", held, l).map((c) => [c.line, c.note])).toEqual([["we paid lots.", undefined]]);
});

test("a failed speech selection stops the edit before any clip is saved", () => {
  const words = Array.from({ length: 15 }, (_, i) => ({ text: "word", start: i * .4, end: i * .4 + .6 }));
  const wave = { start: 0, db: Array(700).fill(-12) };
  const piece = { from: 0, to: 2.5, line: "listen", words: [0, 5] as [number, number] };
  expect(() => heldTo([piece], "talk.mp4", words, wave)).toThrow(/no safe/i);
  expect(() => heldTo([piece], "talk.mp4", words, { start: 0, db: [] })).toThrow(/verify/i);
});

test("typed spans are checked on the project frame grid", () => {
  const words = [{ text: "Listen.", start: 0.6, end: 1.4 }];
  const wave = levels([{ from: 0.6, to: 1.4 }], 2);
  for (const fps of [24, 25, 30, 50, 60]) {
    expect(() => verifySpans([{ from: 0, to: 1.002 }], "talk.mp4", fps, words, wave)).toThrow(/Listen/);
    expect(() => verifySpans([{ from: 0, to: 1.998 }], "talk.mp4", fps, words, wave)).not.toThrow();
  }
});
