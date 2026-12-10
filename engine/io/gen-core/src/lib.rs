//! Generation flows' ground. A flow (flow.rs) names generation steps by what they make (image.generate,
//! video.generate, audio.sfx, mesh.generate, …), its ops in one table (types.rs writes it as raea/gen's TypeScript);
//! modal.rs runs a step on one of raea's own Modal endpoints. The hosted vendors a step runs on (made.app, fal,
//! Replicate, OpenRouter, Fish Audio, Tripo) are the zoo's clients (raea_zoo). ComfyUI is raea-io-gen-comfy; routing
//! and running are raea-io-gen.

pub mod flow;
pub mod modal;
pub mod tsflow;
pub mod types;

/// A setting: the environment, then raea's settings file (raea_io_home::setting).
pub use raea_io_home::setting;
