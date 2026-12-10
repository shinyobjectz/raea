//! Generation flows run: route.rs sends each step of a flow to a backend (made.app, fal, Replicate, OpenRouter, a Modal
//! endpoint, Fish Audio, a ComfyUI server, or a model the host runs locally) and run.rs makes them, cached by content; cli.rs is
//! `raea gen`. The flow format is raea-io-gen-core's, the hosted vendors' clients the zoo's (raea_zoo), ComfyUI import
//! and export raea-io-gen-comfy's, re-exported here as comfy, as is fit (raea-io-gen-fit, a generated model measured
//! and fitted).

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

pub use raea_io_gen_comfy as comfy;
pub use raea_io_gen_fit as fit;
pub use raea_io_gen_core::{flow, modal, setting, tsflow, types};
