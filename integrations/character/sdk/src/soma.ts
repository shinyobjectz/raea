// @raea/character/soma: motion on SOMA's skeleton (NVlabs/SOMA-X, Apache-2.0) on a raea body, which is SOMA's own:
// a motion given as turns, as Kimodo writes one, poses the body joint for joint (the native call character.turns),
// and a pose from a clip or a solver has its twist joints set from its limbs (character.twists). clipOfTurns makes
// a whole motion a clip on the body, for the motion library (sdk/raea/tools/library.ts kimodo).
//
//   const clip = JSON.parse(text) as TurnsClip;            // raea make motion "A person waves" -o wave.clip.json
//   <Character body="soma" pose={turnsPose(soma, clip, frame * (clip.fps / fps))} />
import { native } from "@raea/app/native";
import { captured, qinv, qmul, qnorm, type Pose, type Quat, type Skeleton } from "./character/all";
import type { Clip } from "./clip";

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

/** A motion given as turns as a clip on a SOMA body: each captured joint's turn against its parent, frame by frame,
 * with turns.rs `from_turns`'s arithmetic (a joint's world turn from bind is the motion's turn after the body's turn
 * from bind to the T-pose; a joint the motion doesn't name rides its parent). Pure, so the library is built anywhere. */
export function clipOfTurns(skel: Skeleton & { tpose?: Record<string, Quat> }, name: string, clip: TurnsClip): Clip {
  const n = captured(skel), frames = clip.turns.length, I: Quat = [0, 0, 0, 1];
  const turns = new Float32Array(frames * n * 4), root = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) {
    const given = new Map(clip.names.map((j, i) => [j, clip.turns[f][i]]));
    const world: Quat[] = [];
    for (let i = 0; i < n; i++) {
      const j = skel.joints[i], turn = given.get(j.name);
      world[i] = turn ? qnorm(qmul(turn, skel.tpose?.[j.name] ?? I)) : j.parent >= 0 ? world[j.parent] : I;
      turns.set(j.parent >= 0 ? qnorm(qmul(qinv(world[j.parent]), world[i])) : world[i], (f * n + i) * 4);
    }
    root.set(clip.root[f], f * 3);
  }
  return { name, fps: clip.fps, frames, root, turns };
}
