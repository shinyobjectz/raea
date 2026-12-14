//! raea check's `scene` source (source.rs, `raea check-source scene EDIT.tsx`): a composition's frames stepped without
//! drawing and held to raea_sys_faults::contact (what each part rests on, and parts that clip), raea_sys_faults::stage
//! (3D type that can't be read, parts that snap, a camera that lurches, empty frames: docs/stage-guards.feature), each
//! part's planned detail beside how large the frames show it (docs/goal.feature MK23), raea-sys-measure's light (the light
//! on a subject and across cuts), camera clearance (MK16), the lint weighed as a viewer sees it (docs/notice.feature)
//! and the characters' motion, with verdicts given on those two rules' findings by key (given.rs). Training the viewer
//! model and the motion model, and planting faults to measure them, is the notice bench's (tools/bench/notice).

// how near the camera passes to each solid part, every frame (MK16)
pub mod clearance;
// the composition's characters read from the scene, for the motion rule
mod chars;
// the lint's findings weighed as a viewer of the shot would see them, learning from fixes and verdicts
// (raea_sys_faults::notice)
pub mod faults;
// the verdicts given on faults' and motion's findings by key: the one reading of --real, --fine and their sizes
pub mod given;
mod light;
// each part's planned detail beside how large the frames show it (MK23)
mod lod;
// the characters held to what a body does, and the verdicts and motion model the notice bench shares
pub mod motion;
mod source;
mod stage;

pub use source::{SOURCE_USAGE, Shot, source, span};
