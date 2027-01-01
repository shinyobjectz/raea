// The basic palette uses only Tone. A player resolves names per note, so a
// single part can alternate between synths, drum keys and recorded sounds.
import type { Instrument, PlayedNote } from "../score";

const percussion: Record<number, string> = {
  35: "kick",
  36: "kick",
  37: "rim",
  38: "snare",
  39: "clap",
  40: "snare",
  41: "floor",
  42: "hat",
  43: "floor",
  44: "hat",
  45: "rack",
  46: "open",
  47: "rack",
  48: "rack",
  49: "crash",
  50: "rack",
  51: "ride",
  52: "china",
  53: "ride",
  57: "crash",
};

/** An explicitly named hit wins over a General MIDI drum key. */
export function voiceOf(n: PlayedNote) {
  if (!n.part.drums || n.note.voice || n.part.voice) return n.voice;
  return percussion[n.key ?? -1] ?? n.voice;
}

const patches = {
  keys: {
    oscillator: { type: "fatsine", spread: 7, count: 2 },
    envelope: { attack: 0.006, decay: 0.22, sustain: 0.44, release: 0.28 },
    volume: -13,
  },
  bass: {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.004, decay: 0.13, sustain: 0.66, release: 0.09 },
    volume: -9,
  },
  sub: {
    oscillator: { type: "sine" },
    envelope: { attack: 0.006, decay: 0.1, sustain: 0.9, release: 0.06 },
    volume: -8,
  },
  lead: {
    oscillator: { type: "fatsawtooth", spread: 12, count: 3 },
    envelope: { attack: 0.008, decay: 0.21, sustain: 0.64, release: 0.18 },
    volume: -13,
  },
  pad: {
    oscillator: { type: "fattriangle", spread: 19, count: 4 },
    envelope: { attack: 0.19, decay: 0.38, sustain: 0.72, release: 0.65 },
    volume: -15,
  },
  pluck: {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.002, decay: 0.16, sustain: 0.05, release: 0.14 },
    volume: -11,
  },
} as const;

/** A small, polyphonic default. Unknown names still play their written pitch. */
export const synth: Instrument = (T, out, notes) => {
  const voices = new Map<string, InstanceType<typeof T.PolySynth>>();
  for (const n of notes) {
    const name = voiceOf(n).toLowerCase();
    const at = Math.max(0, n.hit);
    const velocity = n.velocity;
    const length = n.length + Math.min(n.hit, 0);
    if (length <= 0) continue;
    if (
      [
        "kick",
        "snare",
        "clap",
        "hat",
        "open",
        "rim",
        "ride",
        "crash",
        "china",
        "floor",
        "rack",
      ].includes(name)
    ) {
      const kick = name === "kick",
        tom = name === "floor" || name === "rack";
      const metallic = ["hat", "open", "ride", "crash", "china"].includes(name);
      if (!metallic && name !== "clap") {
        const pitch = kick ? 49 : tom ? (name === "rack" ? 155 : 94) : name === "rim" ? 510 : 196;
        const drum = new T.MembraneSynth({
          volume: kick ? -5 : -13,
          pitchDecay: kick ? 0.036 : 0.017,
          octaves: kick ? 3.6 : 1.4,
          envelope: {
            attack: 0.001,
            decay: kick ? 0.32 : tom ? 0.22 : 0.08,
            sustain: 0,
            release: 0.04,
          },
        }).connect(out);
        drum.triggerAttackRelease(pitch, 0.4, at, velocity);
      }
      if (tom) continue;
      const decay =
        name === "hat" ? 0.065 : metallic ? 0.38 : kick || name === "rim" ? 0.018 : 0.15;
      const fizz = new T.Filter(metallic ? 6800 : kick ? 3000 : 1350, "highpass").connect(out);
      const bursts = name === "clap" ? 3 : 1;
      for (let i = 0; i < bursts; i++) {
        const pop = new T.NoiseSynth({
          volume: kick ? -24 : metallic ? -16 : -12,
          envelope: {
            attack: 0.001,
            decay: i + 1 === bursts ? decay : 0.012,
            sustain: 0,
            release: 0.01,
          },
        }).connect(fizz);
        pop.triggerAttackRelease(decay, at + i * 0.011, velocity);
      }
      continue;
    }
    const patch = Object.hasOwn(patches, name) ? (name as keyof typeof patches) : "keys";
    let player = voices.get(patch);
    if (!player) {
      const output =
        patch === "lead" || patch === "bass"
          ? new T.Filter(patch === "lead" ? 3900 : 1100, "lowpass").connect(out)
          : out;
      player = new T.PolySynth(T.Synth, patches[patch]).connect(output);
      voices.set(patch, player);
    }
    player.triggerAttackRelease(
      T.Frequency(n.key ?? 60, "midi").toFrequency(),
      length,
      at,
      velocity,
    );
  }
};
