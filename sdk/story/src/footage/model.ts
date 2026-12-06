// A story told in found footage (docs/story.md, "Footage"): a fourth layer under the telling, beside staging. Staging
// says where a camera stands in a set we build; footage says which real clip shows each beat, where it came from, and
// what we add to it. Clips are a library's (stock, archive, the person's own), each with its provenance and licence,
// what it shows, its light and how its camera moves. Shots cast a clip's range to a beat, and may lay effects into the
// clip's own 3D world (growth on a facade, snow on a street) that change as the story's value turns. Every reference is
// a typed key: a shot can't cast a clip the library doesn't hold, a beat the telling doesn't have, an effect on a surface
// the clip doesn't show, nor follow a value the story doesn't declare. footage/checks.ts holds it to the story and to
// itself (one look across clips, time moving forward, no moment shown twice, effects that can be tracked and that grow
// as the value does); footage/compile.ts turns it into the shot list, frame ranges and credits.
import type { Story } from "../model.ts";

/** The light a clip was shot in, in the order a day runs. A telling that moves through a day keeps to this order. */
export const LIGHTS = ["night", "dawn", "morning", "midday", "afternoon", "golden", "sunset", "dusk"] as const;
export type Light = (typeof LIGHTS)[number];

/** How the camera moves. A locked-off ("static") camera still drifts a few pixels on a tripod: effects pinned to its
 *  world need a solve all the same. "timelapse" can't be solved: its frames are seconds apart. */
export type Move = "static" | "pan" | "tilt" | "push" | "pull" | "walk" | "track" | "drone" | "handheld" | "vehicle" | "timelapse";

/** Where a clip came from: enough to find it again and to credit it. */
export type Source = {
  /** the library ("pexels", "pixabay", "archive.org", "own") */
  library: string;
  /** its id in the library */
  id: string;
  /** its page */
  url?: string;
  /** who shot it */
  by: string;
  /** its licence, as the library names it ("Pexels License", "CC0", "CC BY 4.0") */
  licence: string;
  /** the shoot it belongs to (a date, a batch): clips from one shoot share a look */
  shoot?: string;
};

/** What a camera solve (raea track, or a rotation solve from depth) found: whether the shot can carry 3D. */
export type Solve = {
  mode: "sfm" | "rotation" | "static";
  /** mean reprojection error in pixels */
  error: number | null;
  /** frames solved, and how many of them registered (the rest interpolated) */
  frames: number;
  registered: number;
  /** vertical field of view, degrees */
  fov?: number;
};

/** A clip in the library. `S` is the set of surfaces and things it shows that effects can take hold of. */
export type Clip<S extends string> = {
  /** the file, relative to the project ("assets/stock/37558975.mp4") */
  src: string;
  source: Source;
  /** its length in seconds, frame rate and size in pixels */
  seconds: number;
  fps: number;
  size: readonly [number, number];
  /** where it is, in words ("Wall Street at the NYSE") */
  place: string;
  light: Light;
  move: Move;
  /** what is in frame: surfaces and things ("columns", "street", "people", "sky") */
  has: readonly S[];
  /** the camera's solve, read back once it's run */
  solve?: Solve;
  /** the clip's measured look (mean of its frames): luma and saturation 0..1, warmth -1..1 (blue to orange) */
  look?: { luma: number; sat: number; warmth: number };
};

/** Something laid into a clip's world. `on` is a surface the clip has, or "air" for what floats free (fireflies). */
export type Effect<S extends string> = {
  /** what it is ("vines", "moss", "blooms", "canopy", "fireflies", "sprout"): a name the composition draws by */
  kind: string;
  on: NoInfer<S> | "air";
  /** seconds into the shot it starts and stops growing (0 and the shot's length when left out) */
  from?: number;
  until?: number;
  /** how much of the frame it covers when the shot ends, 0..1: the amount the story's value is read against */
  cover: number;
  /** what it is for, in a sentence */
  why?: string;
};

export type FootageShot<C extends string, S extends string> = {
  id: string;
  /** the beat it tells (a beat's id in the telling) */
  beat: string;
  clip: NoInfer<C>;
  /** where in the clip it starts, seconds, and how long it runs */
  from: number;
  seconds: number;
  /** what the shot is for, in a sentence */
  why?: string;
  effects?: Effect<S>[];
  /** the shot steps back in time on purpose (a flashback): the light-order check lets it pass */
  flashback?: boolean;
};

export type FootageSpec<V extends string, E extends string, T extends string, C extends string, S extends string> = {
  telling: NoInfer<T>;
  /** the cut's frame rate and size; clips are held to them */
  fps: number;
  size: readonly [number, number];
  /** the value the effects follow: where it rises the effects grow, where it falls they recede */
  follows?: NoInfer<V>;
  /** what each event needs on screen: tags a clip `has`, so a beat showing it is cast to a clip that shows it */
  needs?: Partial<Record<NoInfer<E>, readonly NoInfer<S>[]>>;
  /** how far clips' looks may differ before they stop reading as one film (luma, sat: 0..1; warmth -1..1) */
  tolerance?: { luma?: number; sat?: number; warmth?: number };
  clips: Record<C, Clip<S>>;
  shots: FootageShot<C, S>[];
};

export type Footage<V extends string = string, E extends string = string, T extends string = string, C extends string = string, S extends string = string> =
  FootageSpec<V, E, T, C, S> & { kind: "footage"; story: Story<V, string, string, E, string, T> };

export type AnyFootage = Footage<string, string, string, string, string>;

/** A story's footage (NAME.footage.ts): the clips it is told with and the shot each beat gets, every key checked by tsc. */
export function footage<
  V extends string, F extends string, A extends string, E extends string, St extends string, T extends string,
  const C extends string, const S extends string,
>(story: Story<V, F, A, E, St, T>, spec: FootageSpec<V, E, T, C, S>): Footage<V, E, T, C, S> {
  return { ...spec, kind: "footage", story: story as unknown as Story<V, string, string, E, string, T> };
}
