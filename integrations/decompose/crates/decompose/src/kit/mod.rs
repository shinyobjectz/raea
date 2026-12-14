//! The kit: a decomposed game as one engine-neutral kit. The readers (unity, unreal, godot) fill a
//! `scene::Scene` per model and `entity::Entity` rows; `glb::write` and `Kit::save` put them on disk; `classify` says
//! what each entity is to an ad (character, skin, effect, upgrade...).

pub mod classify;
pub mod glb;
pub mod entity;
pub mod scene;
pub mod stage;
pub mod xform;

pub use classify::classify;
pub use entity::{Engine, Entity, Game, Kind, Kit, Out, Rows, SceneEntry, ScenePoint, Skipped, Table, file_safe};
pub use scene::Scene;
