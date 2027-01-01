export type SoundAction =
  | "settle"
  | "return"
  | "shut"
  | "release"
  | "press"
  | "burst"
  | "hit"
  | "insert"
  | "drip"
  | "cycle"
  | "series"
  | "bounce"
  | "step"
  | "flow"
  | "strokes"
  | "rub"
  | "fold"
  | "bed"
  | "motor"
  | "roll"
  | "friction"
  | "sweep"
  | "scatter";

/** A portable map for raea audio and raea foley --library. Paths are relative to the JSON file.
 * An action suggests a performance. Names, tags and file types are open-ended. */
export type SoundLibrary = Record<
  string,
  | string
  | readonly string[]
  | {
      files: readonly string[];
      tags?: string | readonly string[];
      action?: SoundAction;
      /** Seconds from the start of each file. Omit to measure it per recording. */
      attack?: number;
      gainDb?: number;
      /** Pitch and articulation when a score plays the same recordings. */
      root?: number;
      tune?: number;
      release?: number;
      oneShot?: boolean;
      credit?: string;
    }
>;
