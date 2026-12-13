//! raea's model layer (zoo/README.md). Code outside zoo/ names a model by its zoo key, never by an id or a vendor's
//! host: `raea_zoo::raea::nano_banana_2::MADE` is made.app's id for zoo.tsv's raea/nano-banana-2, and a typo there
//! fails to compile (ids.rs, written by zoo/gen.py). Each hosted vendor has one client, in zoo/providers/<vendor>:
//! made.app (one key for 118 image, video and audio models at the provider's price), fal, Replicate, OpenRouter, Fish
//! Audio's speech and Tripo 3D (its own CLI, the user's key), over one HTTP helper (http.rs). `env` names the variable
//! each vendor's key is read from, and `comfy_nodes` is ComfyUI's partner API nodes as those vendors' models. `fns` is
//! the typed prompt functions: a prompt, its input and output schemas and a model by zoo key, versioned by a hash.

/// The typed prompt functions (zoo/fns.tsv, zoo/fns/<id>/), written by zoo/gen.py: each one's Fn and typed input
/// (kept as gen.py writes it, a few lines a function, so it stays under the file limit)
#[rustfmt::skip]
pub mod fns;
mod ids;
/// ONNX models on ONNX Runtime, run on this machine (the ml feature): the model registry, jobs and the model cache
#[cfg(feature = "ml")]
pub mod ml;
mod providers;

pub use ids::*;
pub use providers::{comfy_nodes, fal, fish, http, made, openrouter, replicate, tripo};

/// A setting: the environment, then raea's settings file (raea_io_home::setting).
pub use raea_io_home::setting;
