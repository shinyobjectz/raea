// @raea/character/character: people. A person is a body on SOMA's skeleton (NVlabs/SOMA-X; bones.ts names its joints):
// a skinned glb, its skeleton and its parts (a head, clothes) in one body folder (integrations/character/specs/character.feature
// CH2). Its pose comes from one place (a held pose, a clip at the frame's time, or the motion matcher), and goals on
// top of it put its hands, feet, gaze and seat where the scene's things are, said in the scene's own terms ("the
// right hand on the mouse, flat"), never in body-frame numbers.
//
//   import soma from "./media/characters/soma/skeleton.json" with { type: "json" };
//   registerBody(soma);                                                           // its glbs in media/characters/soma
//   const pose = held(soma, { [B.upperarm("R")]: [-0.2, -0.6, 0.75] });          // or clipPose(clip, t), or the matcher
//   <Character body="soma" pose={pose} position={[0, 0, 1]} yaw={Math.PI}
//     goals={{ hands: { R: { at: MOUSE, point: [0, 0, -1] } }, look: SCREEN }} />
//
// Every joint's rest frame is the world's (the pose the skin is bound in, no bone roll), so a joint's turn is a
// rotation from rest, relative to its parent's. Frame-pure: a pose is a function of its inputs, so a render and a
// live play agree.
export { I, handRest, B, SIDES, BODY_JOINTS, FINGER_JOINTS, sideOf, mirrorName, roleOf, isFinger, skinJoints, add, sub, scale3, dot, cross, len, norm, qmul, qinv, qnorm, qrot, qaxis, qfromTo, slerp, qbasis, eulerXYZ, qyaw, joint, bodyScale, captured, rest, pose, withFingers, setWorld, held, aim, twoBone, softElbows, flatHand, cupHand, ballInHand, palmAt, handAlong, palmFacing, FINGERS, fingerJoints, HAND_LIMITS, RELAXED_HAND, RELAXED_CAPTURE, relaxHands, handPose, capturedHand, HAND_POSES, capturedLocal, alongPath, pathHand, pinchPoint, SKIN_GIVE, closeOn, fingerSegments, surface, handSurface, reach, plant, lookAt, sit, blend, leanToward, solve, toBody, toScene, onJoint, goalsToBody, registerBody, Character, FACE_UNITS, FACE_PRESETS, faceWeights, HAIR_LOOK, HAIR_WESL, SKIN_LOOK, SKIN_SURFACE, SKIN_WESL } from "./character/all";
export type { Quat, Joint, Skeleton, Pose, Posed, Side, Finger, HandShape, Closing, FingerSegment, SurfacePoint, HandGoal, FootGoal, SeatGoal, Goals, Placement, CharacterProps, CharacterGhost, FaceUnit, FacePreset, Face, HairLook } from "./character/all";


// a character takes a thing with its hands, with no capture of the action (integrations/character/specs/hands.feature)
export { take, fetch, fitPose, handShape, placedPose, walkUp } from "./take";
export type { TakeThing, TakeSpec, Taken, Mark } from "./take";
// a body's anatomy: its bones and organs made from its own skeleton, an X-ray of them, and a shot's path through them
export { anatomyOf, hits, Anatomy, Round, ShotPath, Wounds, xrayGhost, xrayParts } from "./anatomy";
export type { AnatomyOf, Hit, AnatomyProps, Piece, Kind, Frame } from "./anatomy";
// motion on SOMA's skeleton (NVIDIA's motion models and datasets) played on a raea body
export { readSomaUsda, somaPose, turnsPose, withTwists } from "./soma";
export type { SomaClip, TurnsClip } from "./soma";
