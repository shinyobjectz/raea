// Reads a file once: what it is, how loud it is every 5 ms, where its shots change, who and what is seen and heard in it,
// and its words.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { probe, samples } from "../ffmpeg.ts";
import { RATE } from "./cut.ts";
import type { Heard } from "./listen.ts";
import { lookThrough, NOTHING } from "./look.ts";

/** Something asked for that can't be done, said in words for whoever asked. */
export class Refused extends Error {}
export async function hashOf(path: string) {
  const h = createHash("sha256");
  for await (const b of createReadStream(path, { highWaterMark: 1 << 22 })) h.update(b);
  return h.digest("hex");
}
export type Told = { text: string; from: number; to: number };

export async function readFile(
  path: string,
  /** `had` gives the words of a file that was read before */
  o: { words?: string; shots?: boolean; had?: (hash: string) => Told[] | undefined } = {},
) {
  const { words, shots = true, had } = o;
  if (!existsSync(path)) throw new Refused(`there's no file ${path}`);
  const { seconds, hears, video } = await probe(path).catch(() =>
    fail(`${path} isn't a video or a sound FFmpeg can read`),
  );
  if (!(seconds > 0))
    throw new Refused(`${path} isn't a video or a sound, or isn't whole: it has no length`);
  const length = Math.floor(seconds * RATE),
    { width = 0, height = 0, fps = 0 } = video ?? {};
  const beside = words ?? path.replace(/\.[^.]+$/, ".words.json"),
    given = existsSync(beside)
      ? JSON.parse(readFileSync(beside, "utf8"))
      : words
        ? fail(`there's no file ${words}`)
        : undefined;
  const sound = async () => {
    const [hash, level] = await Promise.all([
        hashOf(path),
        hears ? levels(path, length) : new Int8Array(Math.ceil(length / 240)).fill(-99),
      ]),
      old = given ? undefined : had?.(hash);
    let told = given ? transcript(given, length, level) : old && { words: old, fixed: [] };
    if (!hears) return { hash, level, told, heard: NOTHING };
    const heard = await listen(
        path,
        told?.words.map((w) => ({ text: w.text, from: w.from / RATE, to: w.to / RATE })),
      ),
      at = <T extends { from: number; to: number }>(l: T[]) =>
        l.map((t) => ({
          ...t,
          from: Math.round(t.from * RATE),
          to: Math.min(length, Math.round(t.to * RATE)),
        }));
    // its own hearing is put right as anyone's transcript is, but that's nothing to be told of
    if (heard.words) told = { words: transcript(heard.words, length, level).words, fixed: [] };
    return {
      hash,
      level,
      told,
      heard: { voices: at(heard.voices), sounds: at(heard.sounds), deaf: heard.deaf },
    };
  };
  const [{ hash, level, told, heard }, looked] = await Promise.all([
    sound(),
    video && shots ? lookThrough(path, video, length) : { shots: [], seen: NOTHING },
  ]);
  return {
    hash,
    size: statSync(path).size,
    length,
    fps,
    width,
    height,
    level,
    hears,
    ...looked,
    looked: !!video && shots,
    heard,
    words: told?.words ?? [],
    fixed: told?.fixed ?? [],
    transcribed: !!told,
  };
}
const fail = (m: string): never => {
  throw new Refused(m);
};

const listen = (path: string, told?: Told[]) =>
  new Promise<Heard>((done) => {
    const w = new Worker(new URL("./listen.ts", import.meta.url), {
        workerData: { listen: path, told },
      }),
      end = (h: Heard) => {
        done(h);
        w.terminate();
      };
    w.on("message", end)
      .on("error", (e: any) => end({ voices: [], sounds: [], deaf: e.message }))
      .on("exit", () => end({ voices: [], sounds: [], deaf: "it stopped before it was done" }));
  });
async function levels(path: string, length: number) {
  const x = await samples(path),
    out = new Int8Array(Math.ceil(length / 240)).fill(-99);
  for (let h = 0; h < out.length; h++) {
    let p = 0;
    const end = Math.min(x.length, (h + 1) * 240);
    for (let i = h * 240; i < end; i++) p += x[i] * x[i];
    out[h] = Math.max(-99, Math.round(10 * Math.log10(p / 240 + 1e-12)));
  }
  return out;
}
/** A transcript as it should have been: in order, inside the file, no word on another or without length. Which words
 *  needed that is told, not hidden. Times are taken as seconds, or as milliseconds where they're named so. */
export function transcript(
  raw: any,
  length: number,
  level: Int8Array,
): { words: Told[]; fixed: string[] } {
  const list: any[] = Array.isArray(raw) ? raw : raw?.words;
  if (!Array.isArray(list))
    throw new Refused("a transcript is a list of { text, from, to }, in seconds");
  const fixed: string[] = [],
    put = (text: string, at: number) => fixed.push(`"${text}" ${(at / RATE).toFixed(2)}`);
  const words: Told[] = [];
  for (const w of list) {
    const text = `${w?.text ?? w?.word ?? ""}`.trim(),
      k = "start_ms" in Object(w) ? RATE / 1000 : RATE;
    let from = Math.round((w?.start_ms ?? w?.from ?? w?.start) * k),
      to = Math.round((w?.end_ms ?? w?.to ?? w?.end) * k);
    if (!text || !Number.isFinite(from) || !Number.isFinite(to) || from >= length || to <= 0) {
      put(text, from || 0);
      continue;
    }
    if (from < 0 || to > length || to <= from) {
      put(text, from);
      from = Math.max(0, from);
      to = Math.min(length, Math.max(to, from + RATE / 50));
    }
    // two people at once are told in the order that reads, their times crossing: only one far out of place is moved
    let i = words.length;
    while (i && words[i - 1].from - from > RATE) i--;
    if (i < words.length) put(text, from);
    words.splice(i, 0, { text, from, to });
  }
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1],
      b = words[i];
    if (b.from >= a.to) continue;
    put(b.text, b.from);
    const middle = Math.round((Math.max(a.from, b.from) + Math.min(a.to, b.to)) / 2);
    a.to = Math.max(a.from + 1, middle);
    b.from = a.to;
    b.to = Math.max(b.to, b.from + 1);
  }
  // a word is often given the silence beside it: an eighth of a second or more of that goes back to being a pause
  for (const w of words) {
    const a = Math.floor(w.from / 240),
      b = Math.ceil(w.to / 240),
      top = Math.max(...level.subarray(a, b)),
      loud = (i: number) => level[i] > top - 22;
    let x = a,
      y = b - 1;
    while (x < y && !loud(x)) x++;
    while (y > x && !loud(y)) y--;
    const from = x - a > 25 ? (x - 4) * 240 : w.from,
      to = b - y > 30 ? (y + 9) * 240 : w.to;
    if (from > w.from || to < w.to) {
      put(w.text, w.from);
      w.from = from;
      w.to = Math.max(to, from + 240);
    }
  }
  return { words: words.filter((w) => w.to > w.from && w.to <= length), fixed };
}
/** Where there's nothing to hear between two moments: no louder than half way from the room to the talk in it. A click is
 *  nothing, but the end of a word isn't. */
export function quiet(level: Int8Array, from: number, to: number): [number, number][] {
  const a = Math.ceil(from / 240),
    b = Math.floor(to / 240),
    [room, talk] = roomOf(level),
    loud = (i: number) => level[i] > Math.max((room + talk) / 2, talk - 18),
    out: [number, number][] = [];
  for (let i = a, start = a; i <= b; i++) {
    if (i < b && !loud(i)) continue;
    let end = i;
    while (end < b && loud(end)) end++;
    const click = end - i < CLICK && i > a && end < b;
    if (click) {
      i = end;
      continue;
    }
    if (i > start) out.push([Math.max(from, start * 240), Math.min(to, i * 240)]);
    i = start = end;
  }
  return out;
}
const CLICK = 16,
  rooms = new WeakMap<Int8Array, [room: number, talk: number]>();
/** How loud a file is where nobody talks, and where someone does. */
function roomOf(level: Int8Array) {
  if (!rooms.has(level)) {
    const l = level.filter((v) => v > -99).sort(),
      at = (share: number) => l[Math.floor(l.length * share)] ?? -99;
    rooms.set(level, [at(0.1), at(0.8)]);
  }
  return rooms.get(level)!;
}
