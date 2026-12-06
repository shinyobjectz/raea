// The staging of a story (docs/story.md, "Staging"): a fourth layer under the telling. A telling says what the audience
// sees and learns, beat by beat; a staging says how a camera shows it: the set and its marks, where each character
// stands and moves, the things that carry the story's facts, and the shots (a beat is one or more), each with its lens,
// its camera and its move. Every reference is a typed key: a shot can't name a mark, an agent or a thing the staging
// doesn't declare, nor a fact the story doesn't. Exact checks (stage/checks.ts) then hold the shots to the story: each
// shown event is on screen, a hidden fact is never legible in frame, the camera keeps to its side of the line, a walk
// fits its seconds. stage/compile.ts turns it into the shot list, the camera per frame, and motion jobs for raea motion.
import type { Story } from "../model.ts";

/** A point on the ground (x, z), in metres. y is up. */
export type XZ = readonly [number, number];
/** A point in space (x, y, z), in metres. */
export type P3 = readonly [number, number, number];

/** Shot sizes, wide to tight, as a figure's height fills the frame: EWS (a speck in its world), WS (the whole body),
 *  MWS (knees up), MS (waist up), MCU (chest up), CU (the face), ECU (a detail of it). INSERT is a thing, close. */
export const SIZES = ["EWS", "WS", "MWS", "MS", "MCU", "CU", "ECU"] as const;
export type Size = (typeof SIZES)[number] | "INSERT";

/** How a body stands: its height, its eyes' height and its hands' height scale from these. */
export type Posture = "stand" | "kneel" | "crouch" | "sit" | "lie";

/** A place: a mark's name, a point on the ground, or a point in space. */
export type Place<M extends string> = NoInfer<M> | XZ | P3;
/** What a camera or a look aims at: a place, an agent (its eyes) or a thing (its middle). */
export type Aim<M extends string, A extends string, H extends string> = Place<M> | NoInfer<A> | NoInfer<H>;

/** A thing on the set that the story turns on: a prop, a light, a far lantern. */
export type Thing<F extends string, M extends string> = {
  at: Place<M>;
  /** its height in metres: how big it reads in frame */
  size: number;
  /** a fact the audience learns by seeing it clearly (the story's `reveals` and `hides` are held to it) */
  reveals?: NoInfer<F>;
  /** the fraction of the frame's height it must fill to be read (default 0.03: a lit lantern at night reads small) */
  legible?: number;
  /** held, how far its centre stands above the hands, as a fraction of its size: 0.5 for a thing held from its base (a
   *  lantern by its ring), -0.5 for one hung from the hand (a bag). Default 0: the hands hold its middle. */
  grip?: number;
  /** held, how far in front of the hands it stands, in metres, the way the holder faces (a lantern held out from the
   *  chest). Default 0. */
  reach?: number;
  /** the heading in degrees its fact is shown toward (writing on paper, a face on a photo): read only from within 60
   *  degrees of it, and never while in a hand (folded, turning, half hidden). Unset: it reads from anywhere, held or not
   *  (a light in the dark). */
  faces?: number;
  /** on screen from the start (default true); an action with `visible` shows or hides it */
  visible?: boolean;
  /** held, it is meant to be large beside its holder (a banner, a door): the scale check lets it pass */
  big?: boolean;
};

/** One thing someone or something does in a shot. Times are seconds from the shot's start; `until` may run past the
 *  shot's end (a walk that carries over a cut). */
export type Action<M extends string, A extends string, H extends string> = {
  who: NoInfer<A> | NoInfer<H>;
  /** what the body does, as a line a motion model reads ("kneels and unfolds a paper lantern on the ledge") */
  does?: string;
  at?: number;
  until?: number;
  /** move there: an agent walks to a ground place, a thing moves to a point (a lantern rising) */
  to?: Place<M>;
  gait?: "walk" | "run";
  /** turn to face an aim, or a heading in degrees (0 faces +z, 90 faces +x) */
  face?: Aim<M, A, H> | number;
  /** eyes on an aim from now on (null: free) */
  look?: Aim<M, A, H> | null;
  /** the posture it ends in */
  posture?: Posture;
  /** an agent takes a thing into its hands, or lets go (null) */
  holds?: NoInfer<H> | null;
  /** a thing appears (true) or goes (false) */
  visible?: boolean;
};

/** Where the camera is and what it aims at. `at` is a point, or an offset from an agent, thing or mark (following it).
 *  `lens` is the focal length in mm on a full-frame (36 mm wide) sensor. */
export type Camera<M extends string, A extends string, H extends string> = {
  at: P3 | { from: Aim<M, A, H>; offset: P3 };
  look: Aim<M, A, H> | { at: Aim<M, A, H>; offset: P3 };
  lens: number;
};

export type Shot<M extends string, A extends string, H extends string> = {
  id: string;
  /** the beat it tells (a beat's id in the telling) */
  beat: string;
  seconds: number;
  size: Size;
  /** what the shot is for, in a sentence: the reason it exists */
  why?: string;
  camera: Camera<M, A, H>;
  /** where the camera ends (eased from `camera` over the shot): a move */
  to?: Partial<Camera<M, A, H>>;
  move?: "static" | "push" | "pull" | "pan" | "tilt" | "track" | "crane" | "arc" | "handheld";
  /** an orbit: degrees the camera swings round what it looks at over the shot (positive is counter-clockwise seen from
   *  above), its distance and height eased toward `to`'s; without it a move is a straight line (which, for an orbit,
   *  would pass through the subject) */
  arc?: number;
  /** who or what the shot is of (default: the first cast member the beat's events name) */
  subject?: NoInfer<A> | NoInfer<H>;
  /** the shot is this agent's view */
  pov?: NoInfer<A>;
  /** the camera crosses the line on screen in this shot, so the next may take the other side */
  crosses?: boolean;
  action?: Action<M, A, H>[];
};

export type Cast<M extends string> = {
  at: Place<M>;
  /** heading in degrees, 0 faces +z */
  facing?: number;
  /** standing height in metres (default 1.7) */
  height?: number;
  posture?: Posture;
};

export type StageSpec<F extends string, A extends string, T extends string, M extends string, H extends string> = {
  telling: NoInfer<T>;
  /** frames a second for the compiled timing (default 24) */
  fps?: number;
  /** width over height (default 16/9) */
  aspect?: number;
  /** the longest a shot may run, in seconds (a generator's clip: Wan's 81 frames at 16 fps are 5.06 s) */
  limit?: number;
  marks: Record<M, XZ | P3>;
  cast: Partial<Record<NoInfer<A>, Cast<M>>>;
  things?: Record<H, Thing<F, M>>;
  /** the set's solids as boxes (min corner, max corner): what hides a subject and where no camera may stand */
  solids?: Record<string, readonly [P3, P3]>;
  /** a thing that stands for an event whose doer isn't cast (a far lantern for "a second lantern rises") */
  events?: Record<string, NoInfer<H>>;
  shots: Shot<M, A, H>[];
};

export type Staging<
  F extends string = string, A extends string = string, T extends string = string, M extends string = string, H extends string = string,
> = StageSpec<F, A, T, M, H> & { kind: "staging"; story: Story<string, F, A, string, string, T> };

export type AnyStaging = Staging<string, string, string, string, string>;

/** A story's staging (NAME.stage.ts): its marks, cast, things, solids and shots, every key checked by tsc. */
export function staging<
  V extends string, F extends string, A extends string, E extends string, S extends string, T extends string,
  const M extends string, const H extends string = never,
>(story: Story<V, F, A, E, S, T>, spec: StageSpec<F, A, T, M, H>): Staging<F, A, T, M, H> {
  return { ...spec, kind: "staging", story: story as unknown as Story<string, F, A, string, string, T> };
}
