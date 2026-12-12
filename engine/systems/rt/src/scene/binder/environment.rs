//! The environment's light as the tracer binds it: the map's uniform, the sun's and sky's ids, the portals, split from
//! bind_group.rs.
use crate::scene::extract::ExtractedEnvironmentMapLight;
use bevy::math::{Mat3, UVec4, Vec3, Vec4};
use bevy::render::{
    render_asset::RenderAssets,
    render_resource::{ShaderType, StorageBuffer, TextureView},
    renderer::{RenderDevice, RenderQueue},
    texture::{FallbackImage, GpuImage},
};
#[derive(ShaderType)]
pub struct GpuEnvironmentMapLight {
    pub light_from_world: Mat3,
    pub intensity: f32,
    // raea: the sun disk (EnvironmentSun) in the map's own space, the cosine of its radius (above 1: no sun) and the sky
    // radiance shown inside it
    pub sun_direction: Vec3,
    pub sun_cos: f32,
    pub sky: Vec3,
    // raea: 1 when some material in the scene is see-through, so trace_ray runs its second query for them; with none
    // (a forest of opaque needles), that query only walked the TLAS again for nothing
    pub any_alpha: u32,
    // raea: the sky portals (SkyPortals), three rows each: the corner and the area, then the two edges
    pub portal_count: u32,
    pub portals: [Vec4; 3 * crate::scene::MAX_SKY_PORTALS],
    // raea (11-25): light selection's fixed share for the sky's sources and their indices (sampling.wesl pick_light)
    pub sky_share: f32,
    pub sky_count: u32,
    pub sky_ids: [UVec4; MAX_SKY_IDS / 4],
}

/// raea: the most sky sources (directional lights and sky portals) light selection gives a share; past it, every
/// source alike as upstream
pub const MAX_SKY_IDS: usize = 16;

/// raea (11-25): the part of light selection's samples the sky's sources share (sampling.wesl pick_light), 0 unless
/// RAEA_SOLARI_SKY_SHARE says (0: every source alike, by count, as upstream)
fn sky_share() -> f32 {
    static SHARE: std::sync::OnceLock<f32> = std::sync::OnceLock::new();
    *SHARE.get_or_init(|| {
        std::env::var("RAEA_SOLARI_SKY_SHARE").ok().and_then(|v| v.parse::<f32>().ok()).filter(|v| (0.0..1.0).contains(v)).unwrap_or(0.0)
    })
}

/// raea: the sky's sources as the uniform holds them: none (every source alike) when there are more than MAX_SKY_IDS
pub fn pack_sky_ids(ids: &[u32]) -> (f32, u32, [UVec4; MAX_SKY_IDS / 4]) {
    let mut out = [UVec4::ZERO; MAX_SKY_IDS / 4];
    if ids.is_empty() || ids.len() > MAX_SKY_IDS {
        return (0.0, 0, out);
    }
    for (i, id) in ids.iter().enumerate() {
        out[i / 4][i % 4] = *id;
    }
    (sky_share(), ids.len() as u32, out)
}

impl Default for GpuEnvironmentMapLight {
    fn default() -> Self {
        Self {
            light_from_world: Mat3::IDENTITY,
            intensity: 0.0,
            sun_direction: Vec3::Y,
            sun_cos: 2.0,
            sky: Vec3::ZERO,
            any_alpha: 0,
            portal_count: 0,
            portals: [Vec4::ZERO; 3 * crate::scene::MAX_SKY_PORTALS],
            sky_share: 0.0,
            sky_count: 0,
            sky_ids: [UVec4::ZERO; MAX_SKY_IDS / 4],
        }
    }
}

/// raea: the environment's sky portals as the uniform holds them (no more than MAX_SKY_PORTALS; one with no area is left
/// out, so `count` may be fewer)
pub fn pack_sky_portals(portals: &[[Vec3; 3]]) -> (u32, [Vec4; 3 * crate::scene::MAX_SKY_PORTALS]) {
    let mut out = [Vec4::ZERO; 3 * crate::scene::MAX_SKY_PORTALS];
    let mut count = 0;
    for [corner, a, b] in portals.iter().take(crate::scene::MAX_SKY_PORTALS) {
        let (u, v) = (*a - *corner, *b - *corner);
        let area = u.cross(v).length();
        if !(area > 1e-6) {
            continue;
        }
        out[3 * count] = corner.extend(area);
        out[3 * count + 1] = u.extend(0.0);
        out[3 * count + 2] = v.extend(0.0);
        count += 1;
    }
    (count as u32, out)
}

/// raea: RAEA_SOLARI_ALPHA_PASS=always runs trace_ray's see-through query even in a scene with no see-through material,
/// as before, to time what skipping it saves
pub(super) fn alpha_pass_always() -> bool {
    static ALWAYS: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ALWAYS.get_or_init(|| std::env::var("RAEA_SOLARI_ALPHA_PASS").as_deref() == Ok("always"))
}

pub(super) fn prepare_environment_map_light<'a>(
    extracted_environment_map_light: &ExtractedEnvironmentMapLight,
    any_alpha: bool,
    sky_ids: &[u32],
    texture_assets: &'a RenderAssets<GpuImage>,
    fallback_texture: &'a FallbackImage,
    buffer: &mut StorageBuffer<GpuEnvironmentMapLight>,
    render_device: &RenderDevice,
    render_queue: &RenderQueue,
) -> &'a TextureView {
    let cubemap = extracted_environment_map_light
        .cubemap
        .as_ref()
        .and_then(|cubemap| texture_assets.get(cubemap));

    let (texture, mut uniform) = match cubemap {
        Some(cubemap) => (
            &cubemap.texture_view,
            GpuEnvironmentMapLight {
                light_from_world: Mat3::from_quat(
                    extracted_environment_map_light.rotation.inverse(),
                ),
                intensity: extracted_environment_map_light.intensity,
                sun_direction: extracted_environment_map_light.sun.map_or(Vec3::Y, |s| s.direction.normalize()),
                sun_cos: extracted_environment_map_light.sun.map_or(2.0, |s| bevy::math::ops::cos(s.angular_size / 2.0)),
                sky: extracted_environment_map_light.sun.map_or(Vec3::ZERO, |s| s.sky),
                any_alpha: 0,
                portal_count: 0,
                portals: [Vec4::ZERO; 3 * crate::scene::MAX_SKY_PORTALS],
                sky_share: 0.0,
                sky_count: 0,
                sky_ids: [UVec4::ZERO; MAX_SKY_IDS / 4],
            },
        ),
        None => (
            &fallback_texture.cube.texture_view,
            GpuEnvironmentMapLight::default(),
        ),
    };

    uniform.any_alpha = any_alpha as u32;
    (uniform.sky_share, uniform.sky_count, uniform.sky_ids) = pack_sky_ids(sky_ids);
    if cubemap.is_some() {
        (uniform.portal_count, uniform.portals) = pack_sky_portals(&extracted_environment_map_light.portals);
    }
    buffer.set(uniform);
    buffer.write_buffer(render_device, render_queue);
    texture
}

