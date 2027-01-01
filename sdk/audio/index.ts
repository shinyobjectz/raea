export { type Drive, type Foley, foley, type Material, type Space } from "../foley";
export type { Fragment, Fragments } from "../fragments";
export { type Texture } from "../texture";
export { type Music, music } from "../music";
export { type MixLane, type MixTime, type MixInsert, mixAmount, mixRack } from "../mixer";
export {
  type Instrument,
  type Interpretation,
  type Note,
  type Phrase,
  type PlayedNote,
  type Score,
  type ScorePart,
  type ScoredMusic,
  type Take,
  type Written,
  partLevel,
  performPart,
  scoreMusic,
} from "../score";
export { scoreMidi } from "../midi";
export {
  type SampleRegion,
  cleanVoice,
  matchSamples,
  sampleSlice,
  suggestRegion,
} from "../sampler";
/** A song's beats, once it has been heard: `const song = await beats(file)`, then <music src={file} start={song.start} />, and
 *  song.at and song.bars are in seconds of the film. song.energy is how full it is at each of song.at, 0 to 1, and song.parts
 *  is where it changes, as { from, to, energy }. */
export const beats = (
  file: string,
): Promise<{
  start: number;
  at: number[];
  bars: number[];
  energy: number[];
  parts: { from: number; to: number; energy: number }[];
}> => (globalThis as any).raea.beats(file);

export { synth } from "./instruments";
export {
  sampleBank,
  type SampleBank,
  type SampleSource,
  type SampleZone,
  type AudioData,
} from "./bank";
export { sampleBytes } from "../ffmpeg";
export type { SoundAction, SoundLibrary } from "./library";
