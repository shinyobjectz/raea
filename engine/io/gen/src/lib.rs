//! Generation flows: what a flow is and how each step of one runs. A flow (flow.rs) names generation steps by what they
//! make (image.generate, video.generate, audio.sfx, mesh.generate, …), its ops in one table (tsflow.rs reads a
//! TypeScript flow). route.rs sends each step to a backend (made.app, fal, Replicate, OpenRouter, a Modal endpoint of
//! your own (modal.rs), Fish Audio, Tripo, or a model the host runs locally) and run.rs makes them, cached by content;
//! cli.rs is `raea gen`. fit measures and fits a generated model before a scene uses it. The hosted vendors' clients are
//! the zoo's (raea_zoo).

pub mod cli;
mod hosted;
pub mod native;
pub mod route;
pub mod run;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_tripo;
#[cfg(test)]
mod tests_keys;

/// a generated model measured and fitted before a scene uses it (raea check's mesh source)
pub mod fit;
pub mod flow;
pub mod modal;
pub mod tsflow;

/// A setting: the environment, then raea's settings file (raea_io_home::setting).
pub use raea_io_home::setting;
