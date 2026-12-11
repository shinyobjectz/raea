//! Apple Vision and Core ML models on frames: faces, hands, hair, depth, objects, optical flow, text, the camera's
//! move, and sound classification. `vision::Vision` is the trait the portable models implement too, in perceive.rs:
//! faces, person mask, saliency, text lines and flow on open models, for perception off Apple. What is read off what
//! they see is layout.rs: a frame's layout (where the subject and the panes are), the framing coach, and the measures
//! of a render built on them (legibility, framing, motion).

#[cfg(target_vendor = "apple")]
pub mod coreml;
#[cfg(target_vendor = "apple")]
pub mod picture;
#[cfg(target_vendor = "apple")]
pub mod face;
#[cfg(target_vendor = "apple")]
pub mod hands;
#[cfg(target_vendor = "apple")]
pub mod hair;
#[cfg(target_vendor = "apple")]
pub mod depth;
#[cfg(target_vendor = "apple")]
pub mod object;
#[cfg(target_vendor = "apple")]
pub mod flow;
pub mod vision;
#[cfg(target_vendor = "apple")]
mod apple_vision;
pub mod textread;
pub mod camera;
pub mod layout;
pub mod perceive;
#[cfg(target_vendor = "apple")]
pub mod sound;
