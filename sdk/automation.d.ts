/** What an automation gets, in the order it's said: seconds of the finished video as they are before it runs. */
export type Word = {
  id: number;
  text: string;
  pick: number;
  source: number /** whose voice, where it could be told: "A" talks most in its source, then "B". Short words are often given to the wrong one */;
  voice?: string;
  from: number;
  to: number;
};
/** The pause between two words, by their numbers. `quiet` is what there's nothing to hear in: a laugh, a bark or a word nobody
 *  wrote down is between two of them. */
export type Gap = {
  from: number;
  to: number;
  after: number;
  before: number;
  quiet: { from: number; to: number }[];
};
/** Each shot of the cut, by the number of its pick. */
export type Shot = { pick: number; source: number; from: number; to: number };
/** What was seen in the footage, by eye and not exactly. A box is its middle and its size, as shares of the footage's own
 *  picture, before any framing. */
export type Box = { x: number; y: number; w: number; h: number };
type On = { pick: number; source: number; from: number };
/** Someone, twice a second. `id` stays theirs through a shot. Joints: nose, leftEye, leftEar, leftShoulder, leftElbow,
 *  leftWrist, leftHip, leftKnee, leftAnkle, and the right ones. The ones that can't be seen aren't there. */
export type Person = On &
  Box & { id: number; face?: Box; joints: Record<string, [x: number, y: number] | undefined> };
/** A thing ("dog"; `like`: "black and white, standing"), writing (about what it says), or a kind of place. */
export type Thing = On & Box & { to: number; name: string; like?: string };
export type Place = On & { to: number; name: string };
/** Something heard ("Music", "Dog", "Applause", "Laughter"). Quiet ones under someone talking are missed. */
export type Sound = On & { to: number; name: string };
export type Seen = {
  people: Person[];
  things: Thing[];
  writing: Thing[];
  places: Place[];
  sounds: Sound[];
};
/** The beats of the file its `song` option names, in seconds from the song's first full bar, and the ones bars begin on. `energy`
 *  is how full it is at each beat, 0 to 1, and `parts` is where that changes. */
export type Song = {
  at: number[];
  bars: number[];
  energy: number[];
  parts: { from: number; to: number; energy: number }[];
};
export type Removal = { readonly why?: string };
export type Remark = { readonly what: string };
export function automation(
  run: (
    cut: { words: Word[]; gaps: Gap[]; shots: Shot[]; song?: Song } & Seen,
    options: any,
  ) => (Removal | Remark)[] | Promise<(Removal | Remark)[]>,
): unknown;
/** Words, or a pause or any stretch with no words in it, less the seconds it should `leave`. Or a whole shot, which is the only
 *  way to take out all of one. */
export function remove(
  what: Word | Word[] | Shot | { from: number; to: number },
  options?: { leave?: number; why?: string },
): Removal;
/** Something `raea check` should say about a moment: a word, a pause, a shot, a second, or anything seen. It changes nothing. */
export function remark(at: { from: number } | number, what: string): Remark;
