// Native export, using exactly the same Tone host and 48 kHz clock as a film.
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "../path";
import { librarySounds } from "../edit/library";
import { voiceOf } from "./instruments";
import type { SampleBank } from "./bank";
import { type Music, played } from "../music";
import { type Score, type ScoredMusic, scoreMusic, partLevel } from "../score";
import { performanceMidi } from "../midi";
import { limiter, loudness, master, RATE, wav } from "../sound";

function isScored(track: Music): track is ScoredMusic {
  return "score" in track && "performance" in track && "stem" in track;
}

type Output = { library?: string[]; out?: string; stems?: boolean; lufs?: number };
async function channels(m: Music) {
  const pair = await played(m);
  const sides = [new Float32Array(pair.length / 2), new Float32Array(pair.length / 2)];
  for (let i = 0; i < pair.length; i++) sides[i % 2][i >> 1] = pair[i];
  return sides;
}
function meters(sides: Float32Array[]) {
  let peak = 0;
  for (const ch of sides) for (const sample of ch) peak = Math.max(peak, Math.abs(sample));
  return { lufs: +loudness(sides).toFixed(2), peakDbfs: +(20 * Math.log10(peak)).toFixed(2) };
}

export async function printAudio(source: Score | Music | ScoredMusic, options: Output) {
  if (!source || typeof source !== "object" || !("parts" in source || "write" in source))
    throw Error("Export a score, scoreMusic(...) or music(...) as the default or a named track");
  let track = "parts" in source ? scoreMusic(source) : source;
  const credits = new Map<string, string>();
  if (options.library?.length && isScored(track)) {
    const bank: SampleBank = Object.create(null);
    for (const {
      files,
      name,
      root,
      gainDb,
      tune,
      attack,
      release,
      oneShot,
      credit,
    } of librarySounds(options.library)) {
      bank[name] = files.map(({ file }) => ({
        src: file,
        root,
        attack,
        tune,
        release,
        oneShot,
        level: 10 ** ((gainDb ?? 0) / 20),
      }));
      if (credit) credits.set(name, credit);
      else credits.delete(name);
    }
    track = track.withSamples(bank);
  }
  const scored = isScored(track) ? track : undefined;
  const raw = await channels(track);
  const mix = options.lufs === undefined ? limiter()(raw, true) : master(raw, options.lufs);
  let folder = resolve(options.out ?? "audio");
  mkdirSync(folder, { recursive: true });
  if (readdirSync(folder).length) folder = mkdtempSync(join(folder, "mix-"));
  const write = (name: string, data: Uint8Array | string) =>
    writeFileSync(join(folder, name), data, { flag: "wx" });
  write("mix.wav", wav(mix));
  const parts = [];
  if (scored) {
    const { score, performance } = scored;
    write("score.mid", performanceMidi(score, performance));
    write("score.json", JSON.stringify(score, null, 2) + "\n");
    for (const [i, part] of score.parts.entries()) {
      if (!partLevel(score, part)) continue;
      const { id, bus } = part;
      const hits = performance[i].map((n) => ({
        at: n.hit,
        length: n.length,
        voice: voiceOf(n),
        key: n.key,
        velocity: n.velocity,
      }));
      const stem = options.stems ? "part-" + String(i + 1).padStart(2, "0") + ".wav" : undefined;
      if (stem) write(stem, wav(await channels(scored.stem(i)), "float32"));
      parts.push({ id, bus, hits, stem });
    }
  }
  const used = new Set(
    parts.flatMap((p) => p.hits.map((note) => credits.get(note.voice))).filter(Boolean),
  );
  if (used.size) write("CREDITS.txt", [...used].join("\n\n") + "\n");
  const report = {
    mix: "mix.wav",
    rate: RATE,
    seconds: mix[0].length / RATE,
    ...meters(mix),
    bpm: scored?.score.bpm,
    midi: scored ? "score.mid" : undefined,
    parts,
    markers: scored?.score.markers,
    automation: scored?.score.mix,
  };
  write("audio.json", JSON.stringify(report, null, 2) + "\n");
  return { folder, ...report };
}
