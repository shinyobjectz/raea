// `raea cut` reads the take's sound to say which cuts have no pause to sit in (src/joins.ts): a gap in the transcript
// isn't a pause until the recording is quiet there. The takes are synthetic: tone bursts for words over a low hiss.
import { describe, expect, test } from "bun:test";
import { edgesOf, joinsOf, levelsOf, levelsOfWav, type Word } from "../src/joins.ts";

const RATE = 16000;

/** A take: hiss at -60 dBFS throughout, a 220 Hz tone at -12 dBFS from each [from, to] */
function take(seconds: number, sounds: [number, number][]): Int16Array {
  const pcm = new Int16Array(seconds * RATE);
  let seed = 1;
  for (let i = 0; i < pcm.length; i++) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    const t = i / RATE;
    const hiss = (seed / 2 ** 31 - 0.5) * 2 * 0.001;
    const tone = sounds.some(([a, b]) => t >= a && t < b) ? 0.25 * Math.sin(2 * Math.PI * 220 * t) : 0;
    pcm[i] = Math.round((hiss + tone) * 32767);
  }
  return pcm;
}

function wav(pcm: Int16Array, channels = 1): Uint8Array {
  const n = pcm.length * channels;
  const b = new Uint8Array(44 + n * 2);
  const v = new DataView(b.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); s(8, "WAVE"); s(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2 * channels, true); v.setUint16(32, 2 * channels, true); v.setUint16(34, 16, true);
  s(36, "data"); v.setUint32(40, n * 2, true);
  // the first channel is the take; any other is silent
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2 * channels, pcm[i], true);
  return b;
}

// four words: "one" and "two" said straight on, a pause, then "three" "four" straight on. The transcript's tokens abut
// throughout, as parakeet's do, so its gaps can't tell the pause from the run-on, and it starts "three" at 1.3 s where
// the take is still quiet until 1.6 s
const words: Word[] = [
  { text: "one", from: 0.5, to: 0.9 },
  { text: "two", from: 0.9, to: 1.3 },
  { text: "three", from: 1.3, to: 2.0 },
  { text: "four", from: 2.0, to: 2.4 },
];
const sounds: [number, number][] = [[0.5, 1.3], [1.6, 2.0], [2.0, 2.4]];

describe("raea cut's joins: a cut with no pause beside it is said", () => {
  const lv = levelsOf(take(3, sounds), RATE);

  test("the take's quiet line sits between its hiss and its words", () => {
    expect(lv.floor).toBeLessThan(-55);
    expect(lv.quiet).toBeGreaterThan(lv.floor);
    expect(lv.quiet).toBeLessThan(-30);
  });

  test("a cut placed in the pause before a word the transcript starts early is fine", () => {
    // word times alone: nothing quiet between the middle of "two" and where the transcript starts "three"
    expect(joinsOf(words, [[2, 3]], lv).quiet[0][0]).toBe(false);
    // raea cut puts that edge on the frame after 1.3 s, inside the quiet the transcript gave to "three"
    const placed = joinsOf(words, [[2, 3]], lv, [[40 / 30, 2.6]]);
    expect(placed.quiet).toEqual([[true, true]]);
    expect(placed.notes).toEqual([]);
  });

  test("a line that starts on a word said straight on from the last is noted, both words named", () => {
    const { quiet, notes } = joinsOf(words, [[1, 1]], lv);
    expect(quiet[0][0]).toBe(false);
    expect(notes[0]).toContain(`"two" at 0.90 s follows "one" with no pause in the take`);
    expect(notes[0]).toContain("start the line where the take pauses");
  });

  test("an end that runs on into the next word is noted; an end before a pause isn't", () => {
    const runsOn = joinsOf(words, [[2, 2]], lv, [[40 / 30, 2.0]]);
    expect(runsOn.quiet).toEqual([[true, false]]);
    expect(runsOn.notes).toHaveLength(1);
    expect(runsOn.notes[0]).toContain(`"three" at 2.00 s runs on into "four"`);
    expect(joinsOf(words, [[0, 1]], lv).quiet[0][1]).toBe(true);
  });

  test("the take's own start and end count as quiet", () => {
    expect(joinsOf(words, [[0, 3]], lv).quiet).toEqual([[true, true]]);
  });

  test("a WAV reads as its PCM does, and a stereo WAV by its first channel", () => {
    const pcm = take(1, [[0.2, 0.6]]);
    const mono = levelsOfWav(wav(pcm));
    const stereo = levelsOfWav(wav(pcm, 2));
    const direct = levelsOf(pcm, RATE);
    expect(Array.from(mono.db)).toEqual(Array.from(direct.db));
    expect(Array.from(stereo.db)).toEqual(Array.from(direct.db));
  });

  test("a WAV that isn't 16-bit PCM is refused, not misread", () => {
    const b = wav(take(1, []));
    new DataView(b.buffer).setUint16(34, 24, true);
    expect(() => levelsOfWav(b)).toThrow("16-bit PCM");
  });
});

describe("raea cut's edges: where each cut goes, from the word times", () => {
  const ws: Word[] = [
    { text: "so", from: 1.0, to: 1.2 },
    { text: "we", from: 1.5, to: 1.7 },
    { text: "went", from: 1.7, to: 2.1 },
    { text: "Um.", from: 3.0, to: 3.0 },
    { text: "home", from: 3.4, to: 3.9 },
  ];

  test("a share of the gap either side, the grid inward: as raea cut has always placed them", () => {
    // "we went": 0.3 s before (lead 0.12), 0.9 s after (tail 0.22, not the last span); "home": the last, 0.6 s tail
    expect(edgesOf(ws, [[1, 2], [4, 4]], 30)).toEqual([
      [Math.ceil(1.38 * 30) / 30, Math.floor(2.32 * 30) / 30],
      [Math.ceil((3.4 - 0.12) * 30) / 30, Math.floor(4.25 * 30) / 30],
    ]);
  });

  test("words that abut get no lead-in, and the grid can start the cut after the word's own start", () => {
    // the bench's lost first words: "went" follows "we" with no transcript gap
    const [[a]] = edgesOf([{ text: "we", from: 1.5, to: 1.71 }, { text: "went", from: 1.71, to: 2.1 }], [[1, 1]], 30);
    expect(a).toBeGreaterThan(1.71);
  });

  test("a word the transcript gives no length is a frame long, never a cut that ends before it starts", () => {
    // off the grid with its neighbours abutting, as in the bench: inward rounding put the end a frame before the start
    const um: Word[] = [{ text: "so", from: 2.5, to: 3.01 }, { text: "Um.", from: 3.01, to: 3.01 }, { text: "right", from: 3.01, to: 3.5 }];
    const [[a, b]] = edgesOf(um, [[1, 1]], 30);
    expect(a).toBeCloseTo(91 / 30, 9);
    expect(b - a).toBeCloseTo(1 / 30, 9);
  });

  test("a jump cut in the take near the start: the cut starts one take frame after it", () => {
    const [[a]] = edgesOf(ws, [[1, 2]], 30, [1.4]);
    expect(a).toBeCloseTo(Math.ceil((1.4 + 1 / 30) * 30) / 30, 9);
  });
});
