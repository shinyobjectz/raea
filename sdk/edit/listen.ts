// Works beside the rest of raea: listens to a file once, for its words where nobody gave them, whose voice says each
// sentence, and what else is heard. Groq's Whisper has the words where there's a key, and nothing stands in for it; with
// none, TinyASR does, on this computer. Times are in seconds until read.ts has put them right.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "../path.ts";
import { align } from "./align.ts";
import { tiny } from "./tiny.ts";
import { ffmpeg, probe, samples } from "../ffmpeg.ts";
import { has, outside } from "../outside.ts";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { model, session, tensor } from "../../zoo/models.ts";

export type Raw = { text: string; from: number; to: number };
/** `who` is A for whoever talks most, then B: the same voice through one file, not from one file to the next. */
export type Heard = {
  words?: Raw[];
  voices: { from: number; to: number; who: string }[];
  sounds: { from: number; to: number; name: string }[] /** why it wasn't all listened to */;
  deaf?: string;
};
const HZ = 16000;

/** Where to part a long sound, `most` samples at a time: in the quietest tenth of a second of each piece's second half. */
export function* pieces(
  x: Float32Array,
  most: number,
): Generator<[at: number, piece: Float32Array]> {
  for (let a = 0; a < x.length; ) {
    let end = x.length,
      low = Infinity;
    if (end - a > most)
      for (let i = a + (most >> 1); i < a + most - 1600; i += 800) {
        let e = 0;
        for (let k = i; k < i + 1600; k++) e += x[k] * x[k];
        if (e < low) {
          low = e;
          end = i + 800;
        }
      }
    yield [a / HZ, x.slice(a, end)];
    a = end;
  }
}

const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Whether it lost its place and says the same few words over and over, as it does where there's little to hear. */
export function loops(words: string[]) {
  const w = words.map(bare);
  for (let n = 1; n <= 8; n++)
    for (let i = n, same = 0; i < w.length; i++) {
      same = w[i] === w[i - n] ? same + 1 : 0;
      if (same >= Math.max(5, n * 3)) return true;
    }
  return false;
}
/** Where somebody talks for a second or more and no words came of it. `talk` is when there's talk, a moment at a time. */
export function holes(words: Raw[], talk: [from: number, to: number][], long: number) {
  const out: [from: number, to: number][] = [],
    ends = [...words].sort((a, b) => a.from - b.from);
  let at = 0;
  for (const w of [...ends, { from: long, to: long }]) {
    // a word before a hole can be said to last all through it
    const said = talk.reduce(
      (sum, [a, b]) => sum + Math.max(0, Math.min(b, w.from) - Math.max(a, at)),
      0,
    );
    if (w.from - at >= 1.5 && said >= 1) out.push([at, w.from]);
    at = Math.max(at, Math.min(w.to, w.from + 1));
  }
  return out;
}
/** Whisper hears half a minute at a time, and loses its place in anything longer: it says things twice, out of order and
 *  at times that can't be. So it's given one piece at a time. It hears a piece again when it still goes round in circles,
 *  and in two halves when it left out what somebody said. */
export async function groq(x: Float32Array): Promise<Raw[]> {
  const dir = mkdtempSync(join(tmpdir(), "raea-heard-")),
    all = [...pieces(x, 28 * HZ)],
    out: Raw[][] = [],
    talk: [number, number][] = [];
  let next = 0,
    n = 0;
  async function hear(at: number, piece: Float32Array, deep = 0): Promise<Raw[]> {
    const file = join(dir, `${n++}.flac`),
      long = piece.length / HZ;
    await ffmpeg(
      ["-f", "f32le", "-ar", `${HZ}`, "-ac", "1", "-i", "-", "-sample_fmt", "s16", file],
      new Uint8Array(piece.buffer),
    );
    let got = await whisper(file, true);
    if (loops(got.map((w) => w.text))) got = await whisper(file, false);
    const here = talk.map(([a, b]): [number, number] => [a - at, b - at]);
    if (long > 6 && deep < 2 && holes(got, here, long).length) {
      const halves = [];
      for (const [t, half] of pieces(piece, Math.round(piece.length * 0.67)))
        halves.push(...(await hear(at + t, half, deep + 1)));
      // some talk is a crowd's, and has no words to be had
      if (halves.length > got.length && !loops(halves.map((w) => w.text))) return halves;
    }
    return got.map((w) => ({ ...w, from: at + w.from, to: at + w.to }));
  }
  try {
    for await (const [from, sure] of kinds(x)) if (sure[0] > 0.5) talk.push([from, from + 0.48]);
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let i = next++; i < all.length; i = next++) out[i] = await hear(...all[i]);
      }),
    );
    return out.flat();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** `ums` has it write down every um and false start, so they can be cut. */
async function whisper(file: string, ums: boolean): Promise<Raw[]> {
  for (let n = 0; ; n++) {
    const form = new FormData();
    for (const [k, v] of [
      ["model", "whisper-large-v3"],
      ["response_format", "verbose_json"],
      ["timestamp_granularities[]", "word"],
      ...(ums ? [["prompt", "Um, so, uh, I- I think, like, this is, this is it. Uh, yeah."]] : []),
    ])
      form.append(k, v);
    form.set("file", new Blob([readFileSync(file)]), "piece.flac");
    const r = await outside("groq/audio/transcriptions", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) {
      // told to wait is not refused: it hears so many pieces a minute, whoever they're from
      if (n === (r.status === 429 ? 12 : 3) || ![429, 500, 502, 503].includes(r.status))
        throw new Error(`Groq answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
      await new Promise((go) =>
        setTimeout(go, Math.min(20, Math.max(+(r.headers.get("retry-after") ?? 0), 2 ** n)) * 1000),
      );
      continue;
    }
    // its words can come without the commas and full stops its text has
    const got = (await r.json()) as any,
      full = `${got.text ?? ""}`.split(/\s+/);
    let i = 0;
    return (got.words ?? []).map((w: any) => {
      const text = `${w.word}`.trim(),
        k = full.slice(i, i + 6).findIndex((t) => bare(t) === bare(text));
      if (k >= 0) i += k + 1;
      return { text: k < 0 ? text : full[i - 1], from: w.start, to: w.end };
    });
  }
}

/** How much of each pitch there is, worked out in place. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let k = n >> 1;
    for (; j & k; k >>= 1) j ^= k;
    j ^= k;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let z = 1; z < n; z *= 2)
    for (let k = 0; k < z; k++) {
      const c = Math.cos((Math.PI * k) / z),
        d = -Math.sin((Math.PI * k) / z);
      for (let p = k; p < n; p += 2 * z) {
        const q = p + z,
          a = re[q] * c - im[q] * d,
          b = re[q] * d + im[q] * c;
        re[q] = re[p] - a;
        im[q] = im[p] - b;
        re[p] += a;
        im[p] += b;
      }
    }
}
/** 80 bands of loudness every 10 ms, less their average, as the voice model was taught on. */
function bands(x: Float32Array): [Float32Array, number] {
  const mel = (f: number) => 1127 * Math.log(1 + f / 700),
    low = mel(20),
    step = (mel(HZ / 2) - low) / 81,
    n = Math.max(0, Math.floor((x.length - 400) / 160) + 1),
    out = new Float32Array(n * 80),
    mean = new Float64Array(80),
    re = new Float64Array(512),
    im = new Float64Array(512);
  for (let t = 0; t < n; t++) {
    const s = x.subarray(t * 160, t * 160 + 400),
      dc = s.reduce((a, v) => a + v, 0) / 400,
      e = new Float64Array(81);
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < 400; i++)
      re[i] =
        (s[i] - dc - 0.97 * (s[Math.max(0, i - 1)] - dc)) *
        (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 399)) ** 0.85;
    fft(re, im);
    for (let k = 1; k < 256; k++) {
      const m = (mel((k * HZ) / 512) - low) / step,
        i = Math.floor(m),
        p = re[k] ** 2 + im[k] ** 2;
      if (i > 0) e[i - 1] += p * (1 - m + i);
      if (i >= 0) e[i] += p * (m - i);
    }
    for (let i = 0; i < 80; i++)
      mean[i] += (out[t * 80 + i] = Math.log(Math.max(e[i], 1.2e-7))) / n;
  }
  return [out.map((v, i) => v - mean[i % 80]), n];
}
/** Which of these voices are one person's: the two groups most alike become one until none are alike, a group with little
 *  to say isn't a person, and each then goes to whoever it's most like. Numbered by how much they say. */
export function group(prints: { v: number[]; long: number }[]): number[] {
  const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  const groups = prints
    .filter((p) => p.long >= 1)
    .sort((a, b) => b.long - a.long)
    .slice(0, 400)
    .map((p) => ({ v: p.v.map((x) => x * p.long), long: p.long }));
  if (!groups.length) return prints.map(() => 0);
  const like = groups.map((a, i) =>
    groups.map((b, j) => (i === j ? -1 : dot(a.v, b.v) / a.long / b.long)),
  );
  for (;;) {
    let best = 0.45,
      i = -1,
      j = -1;
    for (let a = 0; a < groups.length; a++)
      if (groups[a].long)
        for (let b = 0; b < a; b++)
          if (like[a][b] > best) {
            best = like[a][b];
            i = a;
            j = b;
          }
    if (i < 0) break;
    groups[j] = {
      v: groups[j].v.map((x, k) => x + groups[i].v[k]),
      long: groups[j].long + groups[i].long,
    };
    groups[i].long = 0;
    for (let k = 0; k < groups.length; k++) {
      like[i][k] = like[k][i] = -1;
      if (k !== j && groups[k].long)
        like[j][k] = like[k][j] = dot(groups[j].v, groups[k].v) / groups[j].long / groups[k].long;
    }
  }
  groups.sort((a, b) => b.long - a.long);
  const people = groups
    .filter((g, i) => !i || g.long >= 3)
    .map((g) => {
      const l = Math.hypot(...g.v);
      return g.v.map((x) => x / l);
    });
  return prints.map((p) => {
    const near = people.map((v) => dot(v, p.v));
    return near.indexOf(Math.max(...near));
  });
}
async function voices(x: Float32Array, words: Raw[]): Promise<Heard["voices"]> {
  const said: Raw[][] = [],
    prints: { v: number[]; long: number }[] = [],
    at: number[] = [];
  words.forEach((w, i) => {
    const was = words[i - 1];
    if (!was || /[.?!]$/.test(was.text) || w.from - was.to > 0.5) said.push([]);
    said.at(-1)!.push(w);
  });
  if (!said.length) return [];
  const print = await session("campplus.onnx");
  for (const s of said) {
    const [b, n] = bands(
      x.subarray(Math.round(s[0].from * HZ), Math.round((s.at(-1)!.to + 0.05) * HZ)),
    );
    at.push(Math.max(0, n < 12 ? prints.length - 1 : prints.length));
    if (n < 12) continue; // too short to tell: whoever spoke before
    const { data } = Object.values(
        await print.run({ [print.inputNames[0]]: tensor(b, [1, n, 80]) }),
      )[0] as any,
      l = Math.hypot(...data);
    prints.push({ v: Array.from(data as Float32Array, (v) => v / l), long: n / 100 });
  }
  const who = group(prints);
  return said.map((s, i) => ({
    from: s[0].from,
    to: s.at(-1)!.to,
    who: String.fromCharCode(65 + (who[at[i]] ?? 0)),
  }));
}

/** Talk is in the words, rooms and the wind are everywhere, a kind says less than its name, and a voice put on is taken for a cry. */
const DULL =
  /speech|conversation|narration|babbling|silence|^inside|^outside|noise|^sound effect|^animal$|^domestic animals|^livestock|^wild animals|^hands$|^breathing$|^sigh$|cry|whimper|child/i;
/** How sure it is of each kind of sound, about twice a second. */
async function* kinds(x: Float32Array): AsyncGenerator<[from: number, sure: Float32Array]> {
  const yamnet = await session("yamnet.onnx"),
    HOP = 7680,
    MANY = 125;
  for (let a = 0; a + HOP <= x.length; a += MANY * HOP) {
    const {
      data,
      dims: [n],
    } = (
      Object.values(
        await yamnet.run({
          [yamnet.inputNames[0]]: tensor(x.slice(a, a + MANY * HOP + HOP), [
            Math.min(x.length - a, MANY * HOP + HOP),
          ]),
        }),
      ) as any[]
    ).find((t) => t.dims.at(-1) === 521);
    for (let i = 0; i < Math.min(n, MANY); i++)
      yield [a / HZ + i * 0.48, data.subarray(i * 521, (i + 1) * 521)];
  }
}
async function sounds(x: Float32Array): Promise<Heard["sounds"]> {
  const names = readFileSync(await model("yamnet-names.csv"), "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((l) =>
        l
          .replace(/^\d+,[^,]+,/, "")
          .replaceAll('"', "")
          .trim(),
      ),
    out: Heard["sounds"] = [];
  for await (const [from, sure] of kinds(x)) {
    // under talk it's less to be believed
    const to = Math.min(from + 0.96, x.length / HZ),
      least = sure[0] > 0.5 ? 0.5 : 0.3;
    for (const [k] of [...sure.entries()]
      .filter(([k, s]) => s >= least && !DULL.test(names[k]))
      .sort((p, q) => q[1] - p[1])
      .slice(0, 2)) {
      const was = out.findLast((s) => s.name === names[k]);
      if (was && was.to >= from - 0.5) was.to = to;
      else out.push({ from, to, name: names[k] });
    }
  }
  return out;
}
/** What somebody else's video says, without when: "" where nobody talks. A song is given words nobody said, so it's only
 *  asked where there's plainly somebody talking. */
export async function said(path: string): Promise<string> {
  if (!(await probe(path)).hears) return "";
  const x = await samples(path, { rate: HZ });
  let talk = 0;
  for await (const [, sure] of kinds(x)) if (sure[0] > 0.5) talk += 0.48;
  if (talk < 1.5) return "";
  const words = (await groq(x)).map((w) => w.text);
  return loops(words) ? "" : words.join(" ");
}

export async function listen(path: string, told?: Raw[]): Promise<Heard> {
  const out: Heard = { voices: [], sounds: [] };
  try {
    const x = await samples(path, { rate: HZ });
    if (!told) {
      out.words = await (has("groq") ? groq(x) : tiny(x));
      out.words = await align(x, out.words);
    }
    out.sounds = await sounds(x);
    out.voices = await voices(x, told ?? out.words!);
  } catch (e: any) {
    out.deaf = e.cause?.message ? `${e.message} (${e.cause.message})` : e.message;
  }
  return out;
}
if (!isMainThread && workerData?.listen)
  parentPort!.postMessage(await listen(workerData.listen, workerData.told));
