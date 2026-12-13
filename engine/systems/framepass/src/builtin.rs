//! raea's built-in passes, written as frame passes like a project's own (renderer step 2, G-d): the realistic preset's
//! ambient occlusion (builtin/ssao.wgsl, ssao_denoise.wgsl), in place of Bevy's SSAO compute, and its bloom
//! (bloom_down_first.wgsl, bloom_down.wgsl, bloom_up.wgsl), in place of Bevy's bloom node. Each is an engine shader a
//! project can replace or copy (raea-sys-engine-shaders): an empty `engine-shaders/raea_sys_framepass/builtin/ssao.wgsl`
//! is filled with this raea's, and an edited one draws instead.

use bevy::prelude::*;
use serde_json::{json, Value};

use crate::{build, Pass};

const SSAO: (&str, &str) = ("raea_sys_framepass/builtin/ssao.wgsl", include_str!("builtin/ssao.wgsl"));
const SSAO_DENOISE: (&str, &str) = ("raea_sys_framepass/builtin/ssao_denoise.wgsl", include_str!("builtin/ssao_denoise.wgsl"));
const BLOOM_DOWN_FIRST: (&str, &str) = ("raea_sys_framepass/builtin/bloom_down_first.wgsl", include_str!("builtin/bloom_down_first.wgsl"));
const BLOOM_DOWN: (&str, &str) = ("raea_sys_framepass/builtin/bloom_down.wgsl", include_str!("builtin/bloom_down.wgsl"));
const BLOOM_UP: (&str, &str) = ("raea_sys_framepass/builtin/bloom_up.wgsl", include_str!("builtin/bloom_up.wgsl"));

/// The built-in passes' shaders, so a project's engine-shaders folder can fill and replace them
pub(crate) fn declare() {
    raea_sys_engine_shaders::declare(&[SSAO, SSAO_DENOISE, BLOOM_DOWN_FIRST, BLOOM_DOWN, BLOOM_UP]);
}

/// The preset part a built-in pass belongs to, by its name (`<Camera3d passes>` keeps or drops it): "ssao" or "bloom"
pub fn part(pass: &str) -> Option<&'static str> {
    match pass.split('_').next() {
        Some("ssao") => Some("ssao"),
        Some("bloom") => Some("bloom"),
        _ => None,
    }
}

fn text(shader: (&'static str, &'static str)) -> String {
    raea_sys_engine_shaders::text(shader.0, shader.1).into_owned()
}

fn passes(world: &mut World, what: &str, specs: &[Value]) -> Vec<Pass> {
    specs.iter().map(|v| build(world, v, |_, i| Err(format!("{what} reads no image, asked for {i}"))).unwrap_or_else(|e| panic!("{what}: {e}"))).collect()
}

/// The realistic preset's ambient occlusion: a GTAO term at half size, then its denoise into the main pass's ambient
/// occlusion. On the light check's sunroom (A10) it measured mean 1.687 stops, worst 4.351, rmse 0.936 against Bevy
/// SSAO's 1.698, 4.383, 0.931, in 0.168 ms a frame against SSAO's 0.219.
pub fn ambient_occlusion(world: &mut World) -> Vec<Pass> {
    let specs = [
        json!({ "name": "ssao", "at": "before-main", "prepass": true, "wgsl": text(SSAO),
                "uniforms": { "radius": 0.5, "power": 0.75 }, "out": { "name": "ao_raw", "scale": 0.5, "format": "r16float" } }),
        json!({ "name": "ssao_denoise", "at": "before-main", "prepass": true, "wgsl": text(SSAO_DENOISE),
                "textures": { "ao_raw": { "pass": "ao_raw" } }, "out": { "name": crate::targets::AMBIENT_OCCLUSION } }),
    ];
    passes(world, "raea's ambient occlusion", &specs)
}

/// Bloom's levels, as Bevy's (max_mip_dimension 512): the first 512 px tall at the camera's aspect, each next half the
/// last, so its reach on screen is the same at any frame size
pub const BLOOM_LEVELS: usize = 8;
const BLOOM_HEIGHT: u32 = 512;

/// Bevy's Bloom::NATURAL blend constant for level `mip` of `max` (bevy_post_process bloom compute_blend_factor):
/// intensity 0.15, low-frequency boost 0.7 at curvature 0.95, high pass at 1, energy-conserving
pub fn bloom_blend(mip: f32, max: f32) -> f32 {
    let (intensity, boost, curve, high) = (0.15f32, 0.7f32, 0.95f32, 1.0f32);
    let lf = (1.0 - (1.0 - mip / max).powf(1.0 / (1.0 - curve))) * boost * (1.0 - intensity);
    (intensity + lf) * (1.0 - ((mip / max - high) / high).clamp(0.0, 1.0))
}

/// The realistic preset's bloom, Bevy's Bloom::NATURAL as frame passes before the tone curve: the frame downsampled
/// into BLOOM_LEVELS targets, each upsampled into the level above it, the last into the frame.
pub fn bloom(world: &mut World) -> Vec<Pass> {
    let n = BLOOM_LEVELS;
    let max = (n - 1) as f32;
    let level = |k: usize| format!("bloom_{k}");
    let up = |k: usize| format!("bloom_up_{k}");
    let mut specs = vec![json!({ "name": "bloom_down_0", "at": "before-tonemap", "wgsl": text(BLOOM_DOWN_FIRST), "out": { "name": level(0), "height": BLOOM_HEIGHT, "format": "rg11b10ufloat" } })];
    for k in 1..n {
        specs.push(json!({ "name": format!("bloom_down_{k}"), "at": "before-tonemap", "wgsl": text(BLOOM_DOWN),
                           "textures": { "src": { "pass": level(k - 1) } }, "out": { "name": level(k), "height": BLOOM_HEIGHT >> k, "format": "rg11b10ufloat" } }));
    }
    let high = |t: bool| if t { "fn bloom_high(uv: vec2<f32>) -> vec4<f32> { return textureSample(tex_high, samp_high, uv); }\n" } else { "fn bloom_high(uv: vec2<f32>) -> vec4<f32> { return frame(uv); }\n" };
    // level k - 1 from level k's: the smallest is its downsample alone
    for k in (1..n).rev() {
        let low = if k == n - 1 { level(k) } else { up(k) };
        specs.push(json!({ "name": format!("bloom_up_{}", k - 1), "at": "before-tonemap", "wgsl": high(true).to_string() + &text(BLOOM_UP),
                           "uniforms": { "blend": bloom_blend(k as f32, max) }, "textures": { "low": { "pass": low }, "high": { "pass": level(k - 1) } },
                           "out": { "name": up(k - 1), "height": BLOOM_HEIGHT >> (k - 1), "format": "rg11b10ufloat" } }));
    }
    specs.push(json!({ "name": "bloom", "at": "before-tonemap", "wgsl": high(false).to_string() + &text(BLOOM_UP),
                       "uniforms": { "blend": bloom_blend(0.0, max) }, "textures": { "low": { "pass": up(0) } } }));
    passes(world, "raea's bloom", &specs)
}
