// The joints' names: SOMA's (NVlabs/SOMA-X, Apache-2.0), raea's one character skeleton (integrations/character/specs/character.feature CH1,
// CH12). Every part of the SDK names joints through these, never with string literals. SOMA's second neck joint
// (Neck2) and the bone in the palm for each finger (Index1..Pinky1) ride their parents unless something turns them.

export type Side = "L" | "R";

export const SIDES: readonly Side[] = ["L", "R"];

/** the prefix a side's joints carry */
const px = (s: Side) => (s === "L" ? "Left" : "Right");

export const FINGERS = ["thumb", "index", "middle", "ring", "pinky"] as const;

export type Finger = (typeof FINGERS)[number];

const cap = (f: string) => f[0].toUpperCase() + f.slice(1);

/** Joint names, by role. A body's joints are the trunk, then each arm and leg; the fingers come after all of them. */
export const B = {
  pelvis: "Hips",
  /** the spine from the hips up: Spine1 (the waist), Spine2, Chest (which the shoulders and neck hang from) */
  spine: ["Spine1", "Spine2", "Chest"] as const,
  chest: "Chest",
  /** the neck's first joint (SOMA's second, Neck2, rides it unless something turns it) */
  neck: "Neck1",
  head: "Head",
  clavicle: (s: Side) => `${px(s)}Shoulder`,
  upperarm: (s: Side) => `${px(s)}Arm`,
  lowerarm: (s: Side) => `${px(s)}ForeArm`,
  hand: (s: Side) => `${px(s)}Hand`,
  thigh: (s: Side) => `${px(s)}Leg`,
  calf: (s: Side) => `${px(s)}Shin`,
  foot: (s: Side) => `${px(s)}Foot`,
  /** the ball of the foot, where the toes bend */
  ball: (s: Side) => `${px(s)}ToeBase`,
  /** a finger's phalanx k (1 at the knuckle, 3 at the tip; the thumb's 1 is its metacarpal): SOMA's 2 to 4 for a
   * finger (its 1 is the bone in the palm), 1 to 3 for the thumb */
  finger: (f: Finger, k: 1 | 2 | 3, s: Side) => `${px(s)}Hand${cap(f)}${f === "thumb" ? k : k + 1}`,
  arm: (s: Side) => [B.upperarm(s), B.lowerarm(s), B.hand(s)],
  leg: (s: Side) => [B.thigh(s), B.calf(s), B.foot(s)],
  /** both feet's ankles then both balls: L foot, R foot, L ball, R ball */
  feet: () => [B.foot("L"), B.foot("R"), B.ball("L"), B.ball("R")],
};

/** The body's joints in skeleton order (parents first): what a clip turns. SOMA's 23. */
export const BODY_JOINTS: readonly string[] = [
  B.pelvis, ...B.spine, B.neck, "Neck2", B.head,
  ...SIDES.flatMap((s) => [B.clavicle(s), B.upperarm(s), B.lowerarm(s), B.hand(s)]),
  ...SIDES.flatMap((s) => [B.thigh(s), B.calf(s), B.foot(s), B.ball(s)]),
];

/** The fingers' joints a hand pose turns: each side's thumb, index, middle, ring, pinky, 1 to 3. */
export const FINGER_JOINTS: readonly string[] = SIDES.flatMap((s) => FINGERS.flatMap((f) => ([1, 2, 3] as const).map((k) => B.finger(f, k, s))));

/** a joint's side from its name ("" on the midline) */
export function sideOf(name: string): Side | "" {
  return name.startsWith("Left") ? "L" : name.startsWith("Right") ? "R" : "";
}

/** a joint's name on the other side (itself on the midline) */
export function mirrorName(name: string): string {
  if (name.startsWith("Left")) return "Right" + name.slice(4);
  return name.startsWith("Right") ? "Left" + name.slice(5) : name;
}

/** a joint's role, its name without the side: "Leg", "HandIndex3", "Spine1" */
export function roleOf(name: string): string {
  return name.replace(/^(Left|Right)/, "");
}

/** whether a joint is a finger's (the bone in the palm and the tip's end joint count) */
export const isFinger = (name: string): boolean => /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)/.test(name);
