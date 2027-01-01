import { samples } from "../ffmpeg";
import type { SampleRegion } from "../sampler";
import type { Instrument, PlayedNote } from "../score";
import { synth, voiceOf } from "./instruments";

/** Custom decoders can return mono or planar PCM at any native sample rate. */
export type AudioData = Float32Array | { channels: readonly Float32Array[]; sampleRate: number };
export type SampleSource = string | AudioData | (() => AudioData | Promise<AudioData>);
export type SampleZone = {
  src: SampleSource;
  /** MIDI key of the original. Without a root, play a one-shot at its recorded pitch. */
  root?: number;
  /** Fine tuning to apply in cents, and the preferred velocity (0–1). */
  tune?: number;
  velocity?: number;
  /** Frames in the decoded source, at 48 kHz for imported files. */
  region?: SampleRegion;
  /** Seconds of lead-in at the recorded speed, overriding the region’s accent. */
  attack?: number;
  level?: number;
  /** By default pitched notes follow their gate, percussion plays to the end. */
  oneShot?: boolean;
  /** Release after the gate, in seconds. */
  release?: number;
};
type Entry = string | SampleZone;
export type SampleBank = Record<string, Entry | readonly Entry[]>;

async function decode(ctx: BaseAudioContext, src: SampleSource) {
  let pcm: AudioData;
  if (typeof src === "string") {
    const pair = await samples(src, { channels: 2 });
    if (!pair.length) throw Error("No sound in " + src);
    const audio = ctx.createBuffer(2, pair.length / 2, 48000);
    const left = audio.getChannelData(0),
      right = audio.getChannelData(1);
    for (let i = 0; i < left.length; i++) {
      left[i] = pair[2 * i];
      right[i] = pair[2 * i + 1];
    }
    return audio;
  } else pcm = typeof src === "function" ? await src() : src;
  const { channels, sampleRate } =
    pcm instanceof Float32Array ? { channels: [pcm], sampleRate: 48000 } : pcm;
  const length = channels[0]?.length;
  if (!length || channels.some((c) => c.length !== length))
    throw Error("Expected nonempty PCM channels of equal length");
  const audio = ctx.createBuffer(channels.length, length, sampleRate);
  channels.forEach((channel, i) => audio.getChannelData(i).set(channel));
  return audio;
}

// Prefer the nearest root, then velocity layer. Equally close takes rotate
// deterministically, including when a part is bounced on its own.
function choose(zones: SampleZone[], note: PlayedNote, turns: Map<SampleZone, number>) {
  let pitch = Infinity,
    touch = Infinity;
  const best: SampleZone[] = [];
  for (const zone of zones) {
    const distance = Math.abs((zone.root ?? note.key ?? 60) - (note.key ?? zone.root ?? 60));
    const weight = Math.abs((zone.velocity ?? note.velocity) - note.velocity);
    if (distance > pitch || (distance === pitch && weight > touch)) continue;
    if (distance < pitch || weight < touch) best.length = 0;
    pitch = distance;
    touch = weight;
    best.push(zone);
  }
  const turn = turns.get(best[0]) ?? 0;
  turns.set(best[0], turn + 1);
  return best[turn % best.length];
}

/** Build a player from local files or custom decoders. Pass another bank,
 * the included kit, or your own Tone instrument as the fallback. */
export function sampleBank(bank: SampleBank, fallback: Instrument = synth): Instrument {
  const voices = new Map(
    Object.entries(bank).map(([name, entry]) => [
      name,
      [entry].flat().map((e) => (typeof e === "string" ? { src: e } : e)),
    ]),
  );
  const cache = new WeakMap<BaseAudioContext, Map<SampleSource, Promise<AudioBuffer>>>();
  return async (T, out, notes, part) => {
    const ctx = T.getContext().rawContext as BaseAudioContext;
    const buffers = cache.get(ctx) ?? new Map<SampleSource, Promise<AudioBuffer>>();
    cache.set(ctx, buffers);
    const turns = new Map<SampleZone, number>(),
      other: PlayedNote[] = [];
    for (const n of notes) {
      const zones = voices.get(voiceOf(n));
      if (!zones?.length) {
        other.push(n);
        continue;
      }
      const z = choose(zones, n, turns);
      if (!buffers.has(z.src)) buffers.set(z.src, decode(ctx, z.src));
      const audio = await buffers.get(z.src)!;
      const rate = audio.sampleRate;
      const speed =
        2 ** (((n.key ?? z.root ?? 60) - (z.root ?? n.key ?? 60) + (z.tune ?? 0) / 100) / 12);
      const from = Math.max(0, z.region?.from ?? 0);
      const to = Math.min(audio.length, z.region?.to ?? audio.length);
      const accent = Math.max(from, Math.min(to, z.region?.accent ?? from));
      const lead = z.attack ?? (accent - from) / rate;
      const onset = n.hit - (n.note.attack ?? lead / speed);
      const at = Math.max(0, onset);
      const offset = from / rate + (at - onset) * speed;
      const end = at + (to / rate - offset) / speed;
      const release = z.release ?? 0.09;
      const ring = z.oneShot ?? z.root === undefined;
      const stop = ring ? end : Math.min(end, n.hit + n.length + release);
      if (stop <= at) continue;
      const source = ctx.createBufferSource();
      source.buffer = audio;
      source.playbackRate.value = speed;
      const amp = ctx.createGain();
      const level = n.velocity * (z.level ?? 1);
      amp.gain.setValueAtTime(level, at);
      const fade = Math.max(at, Math.min(stop - 0.003, ring ? stop : n.hit + n.length));
      amp.gain.setValueAtTime(level, fade);
      amp.gain.linearRampToValueAtTime(0, stop);
      source.connect(amp);
      if (n.color) {
        const tone = ctx.createBiquadFilter();
        tone.type = n.color < 0 ? "lowpass" : "highshelf";
        tone.frequency.value = n.color < 0 ? 16000 * 2 ** (Math.max(-1, n.color) * 3.2) : 2700;
        tone.gain.value = Math.min(1, n.color) * 7;
        amp.connect(tone);
        T.connect(tone, out);
      } else T.connect(amp, out);
      source.start(at, offset);
      source.stop(stop);
    }
    if (other.length) await fallback(T, out, other, part);
  };
}
