// The words in a sound, heard on this computer by TinyASR: which language it is first, and then only what knows that one.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { model, PACKS } from "../../zoo/models.ts";
import type { Raw } from "./listen.ts";

const HZ = 16000,
  /** how much is given at a time, and how much is listened to for the language, in samples */
  BIT = 30 * HZ,
  ENOUGH = 300 * HZ;

export async function tiny(x: Float32Array): Promise<Raw[]> {
  const read = async (name: Parameters<typeof model>[0]) =>
      new Uint8Array(gunzipSync(readFileSync(await model(name)))),
    { instance } = await WebAssembly.instantiate(readFileSync(await model("tinyasr.wasm")), {
      env: { now: () => performance.now() / 1000 },
    }),
    c = instance.exports as any,
    put = (b: Uint8Array): number => {
      const at = c.tinyasr_alloc(b.length);
      new Uint8Array(c.memory.buffer, at, b.length).set(b);
      return at;
    },
    line = (s: string) => put(new TextEncoder().encode(`${s}\0`)),
    text = (at: number) => {
      const all = new Uint8Array(c.memory.buffer);
      return new TextDecoder().decode(all.subarray(at, all.indexOf(0, at)));
    },
    /** gives a stretch of the sound to something, and takes it back */
    heard = <T>(from: number, to: number, use: (at: number, n: number) => T): T => {
      const s = x.subarray(from, to),
        at = put(new Uint8Array(s.buffer, s.byteOffset, s.byteLength)),
        out = use(at, s.length);
      c.tinyasr_dealloc(at, s.byteLength);
      return out;
    },
    talks = await read("silero_vad.onnx.gz"),
    vad = put(talks),
    tells = await read("tinylid.bin.gz"),
    lid = c.tinylid_load(put(tells), tells.length),
    tongue = put(new Uint8Array(32));
  c.tinylid_set_vad(lid, vad, talks.length);
  // the first stretch anybody talks in says which it is
  const all = line(
    Object.values(PACKS)
      .map(([of]) => of.replaceAll(" ", ","))
      .join(),
  );
  let from = 0;
  while (
    from < x.length &&
    heard(from, from + ENOUGH, (at, n) => c.tinylid_detect(lid, at, n, all, tongue, 32, 0)) !== 1
  )
    from += ENOUGH;
  if (from >= x.length) return [];
  const language = text(tongue),
    pack = Object.keys(PACKS).find((p) => PACKS[p][0].split(" ").includes(language))!,
    knows = await read(`${pack}.tzf.gz`),
    why = put(new Uint8Array(512)),
    ears = c.tinyasr_load(put(knows), knows.length, vad, talks.length, why, 512),
    file = ears && c.tinyasr_file_new(ears, tongue, 0, why, 512),
    out: Raw[] = [];
  if (!file) throw new Error(`TinyASR can't hear ${language}: ${text(why)}`);
  const take = () => {
    for (let at; (at = c.tinyasr_file_next(file)); )
      // where the sound stops in the middle of a thought it writes "..."
      for (const w of JSON.parse(text(at)))
        out.push({ text: w.text.replace(/\.{3}$/, ""), from: w.start, to: w.end });
  };
  for (let i = 0; i < x.length; i += BIT) {
    heard(i, i + BIT, (at, n) => c.tinyasr_file_push(file, at, n));
    take();
  }
  c.tinyasr_file_finish(file);
  take();
  return out.filter((w) => w.text);
}
