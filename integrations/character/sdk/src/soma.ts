// @raea/character/soma: motion on SOMA's skeleton (NVlabs/SOMA-X, Apache-2.0) on a raea body, which is SOMA's own:
// a motion given as turns, as Kimodo writes one, poses the body joint for joint (the native call character.turns),
// and a pose from a clip or a solver has its twist joints set from its limbs (character.twists).
//
//   const clip = JSON.parse(text) as TurnsClip;            // raea make motion "A person waves" -o wave.clip.json
//   <Character body="soma" pose={turnsPose(soma, clip, frame * (clip.fps / fps))} />
import { native } from "@raea/app/native";
import type { Pose, Quat, Skeleton } from "./character/core";

type Vec3 = [number, number, number];

/** A motion on SOMA's skeleton given as turns, as Kimodo writes one: per frame where the hips are (metres) and each
 * named joint's world turn from SOMA's T-pose. */
export interface TurnsClip {
  fps: number;
  names: string[];
  root: Vec3[];
  turns: Quat[][];
}

/** A SOMA body (a skeleton whose rig is "soma", with each joint's turn from bind to the T-pose in `tpose`) posed by
 * a motion's turns at a frame, its twist joints set (the native call character.turns): nothing is fitted, since the
 * body and the motion share a skeleton. */
export function turnsPose(skel: Skeleton & { tpose?: Record<string, Quat> }, clip: TurnsClip, frame: number): Pose {
  const f = Math.max(0, Math.min(clip.turns.length - 1, Math.round(frame)));
  const joints = skel.joints.map((j) => ({ name: j.name, parent: j.parent, head: j.head, tail: j.tail }));
  return native("character.turns", { joints, tpose: skel.tpose ?? {}, names: clip.names, turns: clip.turns[f], root: clip.root[f] }).pose;
}

/** A SOMA body's pose with its twist joints set from its limbs' turns (the native call character.twists): for a
 * pose from a clip or a solver, which turn the named joints only. A body without twist joints comes back as it is. */
export function withTwists(skel: Skeleton, pose: Pose): Pose {
  const joints = skel.joints.map((j) => ({ name: j.name, parent: j.parent, head: j.head, tail: j.tail }));
  return native("character.twists", { joints, pose }).pose;
}
