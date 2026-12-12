//! Fog as one medium in a grid along the view (froxel.rs), glass seen through that fog (froxel_glass.rs), flames
//! drawn as volumes lit into it (fire.rs), Bevy's volumetric fog marched at a fraction of the frame (half) and
//! simulated smoke, clouds and contrails (volume). Each frame's fog is a function of that frame.
//!
//! Plugins (each module's install): froxel and half read FroxelFog, HalfFog and FogVolume; froxel_glass, fire and
//! volume write their materials and images from FrameRows (fire, volume: in FrameSystems' Rows..Tag). No public sets.

use std::collections::BTreeMap;

use bevy::prelude::*;
use raea_core_program::ir::V;
use raea_sys_frame::*;
use raea_sys_frame::bevy_api;

/// The box a fire's or a volume's row puts it in (its foot at x y z, so its centre is half its height up) as the
/// shader takes it: centre and size, each side at least `least`. The entity's own transform, visibility and placement
/// are sync_meshes's, as any mesh's.
fn placed(v: &BTreeMap<String, V>, least: f32) -> (Vec3, Vec3) {
    let size = Vec3::new(num(v, "scale_x", 1.0), num(v, "scale_y", 1.0), num(v, "scale_z", 1.0)).abs().max(Vec3::splat(least));
    (Vec3::new(num(v, "x", 0.0), num(v, "y", 0.0) + size.y / 2.0, num(v, "z", 0.0)), size)
}

pub mod froxel;
pub mod froxel_glass;
pub mod fire;
pub mod half;
pub mod volume;

#[cfg(test)]
raea_sys_frame::plugin_test!(true, raea_sys_frame::install, (froxel::install, froxel_glass::install, fire::install, half::install, volume::install));
