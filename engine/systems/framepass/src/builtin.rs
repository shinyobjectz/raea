//! raea's built-in passes, written as frame passes like a project's own (renderer step 2, G-d): the realistic preset's
//! ambient occlusion (builtin/ssao.wgsl and ssao_denoise.wgsl), which takes the place of Bevy's SSAO compute. Each is
//! an engine shader a project can replace or copy (raea-sys-engine-shaders): an empty
//! `engine-shaders/raea_sys_framepass/builtin/ssao.wgsl` is filled with this raea's, and an edited one draws instead.

use bevy::prelude::*;
use serde_json::json;

use crate::{build, Pass};

const SSAO: (&str, &str) = ("raea_sys_framepass/builtin/ssao.wgsl", include_str!("builtin/ssao.wgsl"));
const SSAO_DENOISE: (&str, &str) = ("raea_sys_framepass/builtin/ssao_denoise.wgsl", include_str!("builtin/ssao_denoise.wgsl"));

/// The built-in passes' shaders, so a project's engine-shaders folder can fill and replace them
pub(crate) fn declare() {
    raea_sys_engine_shaders::declare(&[SSAO, SSAO_DENOISE]);
}

/// The realistic preset's ambient occlusion: a GTAO term at half size, then its denoise into the main pass's ambient
/// occlusion. On the light check's sunroom (A10) it measured mean 1.687 stops, worst 4.351, rmse 0.936 against Bevy
/// SSAO's 1.698, 4.383, 0.931, in 0.168 ms a frame against SSAO's 0.219.
pub fn ambient_occlusion(world: &mut World) -> Vec<Pass> {
    let specs = [
        json!({ "name": "ssao", "at": "before-main", "prepass": true, "wgsl": raea_sys_engine_shaders::text(SSAO.0, SSAO.1),
                "uniforms": { "radius": 0.5, "power": 0.75 }, "out": { "name": "ao_raw", "scale": 0.5, "format": "r16float" } }),
        json!({ "name": "ssao_denoise", "at": "before-main", "prepass": true, "wgsl": raea_sys_engine_shaders::text(SSAO_DENOISE.0, SSAO_DENOISE.1),
                "textures": { "ao_raw": { "pass": "ao_raw" } }, "out": { "name": crate::targets::AMBIENT_OCCLUSION } }),
    ];
    specs.iter().map(|v| build(world, v, |_, i| Err(format!("raea's ambient occlusion reads no image, asked for {i}"))).unwrap_or_else(|e| panic!("raea's ambient occlusion: {e}"))).collect()
}
