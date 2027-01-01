// A part can belong to the musical grid or to picture time. Keep the written
// score intact so a different take can always start from the same notes.
import { sampleBank, type SampleBank } from "./audio/bank";
import { synth } from "./audio/instruments";
import { type Music, music } from "./music";
import { type MixLane, mixRack, type MixInsert } from "./mixer";

export type Note = {
  /** Position in its phrase. Length uses the same units as position. */
  at: number;
  length?: number;
  /** Optional for recordings, gestures and other unpitched events. */
  key?: number;
  voice?: string;
  velocity?: number;
  /** Seconds from the beginning of a sample to its audible attack. */
  attack?: number;
  /** Free-form direction for the interpreter. */
  tags?: string[];
};
export type Phrase = {
  at: number;
  notes: readonly Note[];
  repeat?: number;
  every?: number;
  transpose?: number;
  take?: string;
};
export type ScorePart = {
  id: string;
  voice?: string;
  clock?: "beats" | "seconds";
  phrases: readonly Phrase[];
  take?: string;
  bus?: string;
  /** Linear level. Automation points multiply it, in the part's clock. */
  level?: number;
  envelope?: readonly (readonly [number, number])[];
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  /** Zero-based MIDI program. Drum keys are sent on MIDI channel 10. */
  program?: number;
  drums?: boolean;
};
export type Score = {
  bpm: number;
  /** Optional effects and sends for a part, a shared bus, or the master. */
  mix?: readonly MixLane[];
  /** Musical bar length in quarter notes. Defaults to four. */
  bar?: number;
  /** Length and marker positions always use picture seconds. */
  seconds: number;
  markers?: readonly { at: number; name: string }[];
  parts: readonly ScorePart[];
};
export type Written = {
  part: ScorePart;
  phrase: Phrase;
  note: Note;
  index: number;
  repeat: number;
  take?: string;
  voice: string;
  key?: number;
  beat: number;
  /** Intended attack in picture seconds. */
  grid: number;
};
export type Interpretation = {
  /** Signed seconds relative to the intended attack. */
  shift?: number;
  /** Multipliers on velocity and held duration. */
  strength?: number;
  gate?: number;
  /** Optional timbre control left to the instrument. */
  color?: number;
};
export type Take = (written: Written) => Interpretation | undefined;
export type PlayedNote = Written & {
  /** Start playing at 'start', skipping 'skip' source seconds. */
  start: number;
  skip: number;
  hit: number;
  length: number;
  velocity: number;
  color: number;
};

export function partLevel(score: Score, part: ScorePart) {
  return part.mute || (!part.solo && score.parts.some((p) => p.solo)) ? 0 : (part.level ?? 1);
}

/** Resolve one part independently, including when muted, for stem and take editing. */
export function performPart(score: Score, part: ScorePart, interpret?: Take): PlayedNote[] {
  const quarter = 60 / score.bpm;
  const unit = part.clock === "seconds" ? 1 : quarter;
  const notes: PlayedNote[] = [];
  for (const phrase of part.phrases) {
    const count = phrase.repeat ?? 1;
    const every = phrase.every ?? score.bar ?? 4;
    for (let repeat = 0; repeat < count; repeat++) {
      for (const [index, note] of phrase.notes.entries()) {
        const at = phrase.at + every * repeat + note.at;
        const grid = at * unit;
        const written = {
          part,
          phrase,
          note,
          index,
          repeat,
          grid,
          beat: part.clock === "seconds" ? grid / quarter : at,
          take: phrase.take ?? part.take,
          voice: note.voice ?? part.voice ?? part.id,
          key: note.key === undefined ? undefined : note.key + (phrase.transpose ?? 0),
        };
        const feel = interpret?.(written);
        const hit = grid + (feel?.shift ?? 0);
        const length = (note.length ?? 1) * unit * (feel?.gate ?? 1);
        const onset = hit - (note.attack ?? 0);
        const velocity = Math.max(0, Math.min(1, (note.velocity ?? 1) * (feel?.strength ?? 1)));
        if (onset >= score.seconds || hit + length <= 0 || length <= 0 || !velocity) continue;
        notes.push({
          ...written,
          hit,
          length,
          velocity,
          color: feel?.color ?? 0,
          start: Math.max(0, onset),
          skip: Math.max(0, -onset),
        });
      }
    }
  }
  return notes.sort((a, b) => a.start - b.start);
}

type Tone = typeof import("tone");
type Send = InstanceType<Tone["Gain"]>;
/** A player can use any Tone instrument, sample, effect or bus. Connect to the
 * supplied gain for part automation, level and pan. Called once per audible part. */
export type Instrument = (
  tone: Tone,
  out: Send,
  notes: PlayedNote[],
  part: ScorePart,
) => void | Promise<void>;

export type ScoredMusic = Music & {
  score: Score;
  performance: PlayedNote[][];
  /** Isolated part after its own level, automation, panning and inserts. */
  stem: (index: number) => Music;
  /** Overlay recordings on this take without recalculating the performance. */
  withSamples: (bank: SampleBank) => ScoredMusic;
};

/** Resolve the take once. The mix, stems and MIDI share its timing and dynamics. */
export function scoreMusic(
  score: Score,
  instrument: Instrument = synth,
  interpret?: Take,
  inserts?: Record<string, MixInsert>,
): ScoredMusic {
  if (
    !(
      score.bpm > 0 &&
      Number.isFinite(score.bpm) &&
      score.seconds > 0 &&
      Number.isFinite(score.seconds)
    )
  )
    throw Error("Expected positive, finite score.bpm and score.seconds");
  const performance = score.parts.map((part) => performPart(score, part, interpret));
  return arrange(score, performance, instrument, inserts);
}
function arrange(
  score: Score,
  performance: PlayedNote[][],
  instrument: Instrument,
  inserts?: Record<string, MixInsert>,
): ScoredMusic {
  const render = (index?: number) =>
    music(score.seconds, async (T) => {
      T.getTransport().bpm.value = score.bpm;
      const mix =
        index === undefined
          ? score.mix
          : score.mix?.filter((l) => l.target === score.parts[index].id);
      let rack: ReturnType<typeof mixRack> | undefined;
      if (mix?.length) {
        const ctx = T.getContext().rawContext as BaseAudioContext;
        const sum = ctx.createGain();
        T.connect(sum, T.getDestination());
        rack = mixRack(ctx, sum, mix, score, inserts);
      }
      for (const [i, part] of score.parts.entries()) {
        if (index !== undefined && i !== index) continue;
        const level = partLevel(score, part);
        if (!level) continue;
        const panner = new T.Panner(part.pan ?? 0);
        if (rack) panner.connect(rack.input(part.bus, part.id));
        else panner.toDestination();
        const out = new T.Gain(level).connect(panner);
        if (part.envelope?.length) {
          const unit = part.clock === "seconds" ? 1 : 60 / score.bpm;
          out.gain.setValueAtTime(level, 0);
          for (const [at, amount] of part.envelope)
            out.gain.linearRampToValueAtTime(level * amount, at * unit);
        }
        await instrument(T, out, performance[i], part);
      }
    });
  return {
    ...render(),
    score,
    performance,
    stem: render,
    withSamples: (bank) => arrange(score, performance, sampleBank(bank, instrument), inserts),
  };
}
