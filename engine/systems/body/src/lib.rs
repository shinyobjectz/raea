//! The character's body in Rust (integrations/character/specs/hands.feature), for the engine; integrations/character/sdk is it in TypeScript. Plain maths on
//! glam, no engine.
//!
//! - `rig`: SOMA's skeleton, poses, forward kinematics, a hand's frame, and a stand-in body.
//! - `arm`: two-bone IK with a pole, a reach that leans the trunk, the wrist's twist shared with the forearm, and
//!   SOMA-X's twist joints.
//! - `limits`: each joint's range as anatomical angles, a turn brought inside it, a pose's violations.
//! - `fit`: a pose fitted to points seen (SOMA-X's analytical pose inversion), for a body posed from marks.
//! - `shape`: a solid as a signed distance: ray casts, normals, clearance.
//! - `json`: character.fit, character.hand, character.turns and character.twists, asked for as JSON.
//! - `turns`: a motion given as SOMA turns (Kimodo's) posed on the body, its twist joints set.
//! - `prior`: SOMA-X's hand pose prior on raea's fingers: a hand's shape from a few numbers, and how odd a hand is.
//! - `grab`: procedural arms and hands: a body reaches for a thing, takes it with one hand or two, carries it and
//!   puts it down or throws it, as a function of time (the native calls character.take and character.fit).

pub mod arm;
pub mod fit;
pub mod grab;
pub mod json;
pub mod limits;
pub mod prior;
pub mod rig;
pub mod shape;
pub mod turns;

pub use arm::{ArmOptions, IkReport, forearm_twist, reach, twist_joints, two_bone};
pub use turns::{from_turns, set_twists, with_twists};
pub use fit::{Mark, fit, marks_of};
pub use json::{FIT_ANSWER, FIT_ARGS, HAND_ANSWER, HAND_ARGS, TURNS_ANSWER, TURNS_ARGS, TWISTS_ARGS, fit_json, hand_json, turns_json, twists_json};
pub use limits::{Angles, angles_of, clamp_turn, violations};
pub use shape::{Hit, Solid, Thing};
pub use rig::{HandRest, Pose, Posed, Sample, Side, Skeleton, hand_rest, mannequin, role_of};
