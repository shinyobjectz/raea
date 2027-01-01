import { basename, join, resolve } from "node:path";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { samples } from "../ffmpeg.ts";
import { wav } from "../sound.ts";
import { cleanVoice, matchSamples, suggestRegion } from "../sampler.ts";
import { attacks } from "./cues.ts";
import { RATE } from "./cut.ts";

/** Time is the source clock in samples, even when the source is a movie.
 * Keep an unprocessed excerpt. No suggested edit changes what the caller requested. */
export async function sampleOf(file: string, at: number, count: number, destination?: string) {
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(at) || at < 0)
    throw Error("Choose a positive sample duration and a non-negative start.");
  const raw = await samples(file, { channels: 2, from: at / RATE, seconds: count / RATE });
  if (!raw.length) throw Error("No audio in this interval. Check the track and time.");
  const n = raw.length >> 1;
  const channels = [0, 1].map((c) => Float32Array.from({ length: n }, (_, i) => raw[2 * i + c]));
  const strongest = channels.map((x) => x.reduce((a, b) => a + b * b, 0));
  const [reference, voice] = matchSamples(channels, channels.map(cleanVoice));
  const region = suggestRegion(voice[Number(strongest[1] > strongest[0])]);
  const names = ["raw.wav", "voice.wav", "sample.json", "listen.html"];
  let folder = resolve(destination ?? basename(file) + ".sample");
  mkdirSync(folder, { recursive: true });
  if (names.some((name) => existsSync(join(folder, name))))
    folder = mkdtempSync(join(folder, "cut-"));
  const report = {
    file: basename(file),
    folder,
    rate: RATE,
    from: at,
    to: at + n,
    region,
    sourceAccent: at + region.accent,
    attacks: attacks(raw).map((e) => e.at),
    raw: names[0],
    voice: names[1],
    treatment:
      "82 Hz high-pass and adaptive attenuation of steady noise, with level trim. Region based on voice, attacks on raw. Timings are samples relative to the cut except from, to and sourceAccent.",
  };
  const save = (key: number, contents: Buffer | string) =>
    writeFileSync(join(folder, names[key]), contents, { flag: "wx" });
  save(0, wav(channels));
  save(1, wav(voice));
  save(2, JSON.stringify(report, null, 2) + "\n");
  // The self-contained A/B page can be moved away from the source and its path.
  const clips = [reference, voice].map((x) => wav(x).toString("base64"));
  const page = readFileSync(new URL("./sample.html", import.meta.url), "utf8");
  const data = JSON.stringify({ data: clips, n, anchor: region.accent, at });
  save(3, page.replace("/*SAMPLE_DATA*/", data));
  return report;
}
