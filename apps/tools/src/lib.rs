//! The verbs that run raea's local tools: sound (`raea make sao`, `tokensynth`, `setup-audio`, `sounds`: foley and an
//! instrument's notes made by local models, and the open sample libraries), `raea make splat` (footage trained into a
//! Gaussian splat), `raea song` (a song's energy map, apps/tools/src/song.rs) and `raea gen` (generation flows on
//! made.app, fal, Replicate, OpenRouter, Modal and ComfyUI, with sao as the local model: apps/tools/src/generate.rs). It also sets an agent up for
//! `raea skills install` (its MCP servers, skills and hooks) and runs those hooks (`raea hook`, agent_hooks/hook.rs).

pub mod generate;
/// `raea make motion` and `raea setup motion`: body motion made by Kimodo, on MLX on a Mac, on PyTorch elsewhere (integrations/character/crates/motion)
pub use raea_app_motion as motion;
pub mod song;
pub mod sound;
pub mod splat;

/// the MCP servers `raea skills install` offers an agent (blender, for a running Blender; forma, for hard-surface parts)
pub mod agent_mcp;
/// the hooks `raea skills install` adds an agent, and `raea hook`, which runs them
pub mod agent_hooks;
/// Grok Bot as a `raea skills install` target: its copy staged on this Mac, and the links that finish it in Grok Bot
pub mod agent_grokbot;
/// where each agent reads a person's skills
pub mod agent_skills;
/// `raea setup blender` and `raea blender run`
pub mod blender;
