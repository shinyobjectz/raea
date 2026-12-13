//! Materials: a row's mesh (primitives and buffers, mesh/), its standard material and maps (maps.rs) and how a texture
//! is read (sampler/), a model's materials re-covered (surface.rs), decals (decal.rs), and surfaces beyond the standard
//! material: toon (cel) surfaces and their ink outlines (toon.rs), meshes that cast shadows without being drawn
//! (shadow_only.rs), materials written in TypeScript (shader_material.rs, docs/bevy-ts.feature G20).
//!
//! Plugins (each module's install): shadow_catch, shadow_only, shader_material and tint each add their Material, with
//! no systems, messages or public SystemSets of their own.

use std::collections::{BTreeMap, HashMap};

use bevy::prelude::*;
use raea_core_program::ir::V;
use raea_sys_frame::*;

pub mod clay;
pub mod decal;
pub mod fields;
pub mod lightmap;
pub mod maps;
pub mod mesh;
pub mod sampler;
pub mod surface;
pub mod swapped;
pub mod shadow_only;
pub mod shadow_catch;
pub mod shader_material;
pub mod tint;

#[cfg(test)]
raea_sys_frame::plugin_test!(true, raea_sys_frame::install, (shadow_catch::install, shadow_only::install, shader_material::install, tint::install));
