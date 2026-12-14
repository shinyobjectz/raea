//! raea-decompose: a shipped Unity, Godot or Unreal game taken apart into a kit an ad can be built from, with no
//! editor and without running the game (integrations/decompose/specs/decompose.feature). `kit` is the engine-neutral
//! kit (entities, glb models, data tables); `unity`, `godot` and `unreal` read each engine's build into it; `unpack`
//! finds the engine in a package or folder; `le` reads their little-endian numbers.

pub mod godot;
pub mod kit;
pub mod le;
pub mod unity;
pub mod unpack;
pub mod unreal;
