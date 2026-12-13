//! A pass's own texture (renderer step 2, G-b): `out: {name, scale, format}` writes it in place of the frame, a later
//! pass reads it among its textures as `{pass: NAME}`. Parsed and checked here, allocated each frame per view.

use std::collections::HashMap;

use bevy::prelude::*;
use bevy::render::{
    camera::ExtractedCamera,
    render_resource::*,
    renderer::RenderDevice,
    texture::{CachedTexture, TextureCache},
    view::ViewTarget,
};
use serde_json::Value;

use crate::{At, FramePasses, Pass};

/// The target a before-main pass writes for the main pass's ambient occlusion (renderer step 2, G-c): drawn into SSAO's
/// texture at the camera's size, in its format, in place of SSAO's compute (bevy_pbr RaeaOwnAmbientOcclusion), so the
/// main pass darkens only ambient and indirect light by it, as it does by SSAO's.
pub const AMBIENT_OCCLUSION: &str = "ambient_occlusion";

/// The target a before-main pass writes for the main pass's indirect diffuse light (renderer step 2, G2): a texel a
/// pixel at the camera's size in rgba16float, the light arriving (rgb, which the main pass turns into the light sent back
/// by the surface's diffuse colour and its ambient occlusion) and, in alpha, 0 where the pass has none there (the main
/// pass then lights as it would without, from the environment map and the ambient light) or 1 plus how open the surface
/// is to the sky (0 to 1, which scales the environment map's reflection). Bound to the main pass as raea GI's screen is
/// (bevy_pbr RaeaGiScreen): the traced preset's screen probes write it, and a project's pass writing it replaces them.
/// A pass after the main pass reads it whether or not a pass wrote it: the traced preset's, else zeros.
pub const INDIRECT_LIGHT: &str = "indirect_light";

/// A target the main pass reads (`AMBIENT_OCCLUSION`, `INDIRECT_LIGHT`): kept though no pass reads it
pub(crate) fn main_reads(name: &str) -> bool {
    name == AMBIENT_OCCLUSION || name == INDIRECT_LIGHT
}

/// A pass's own texture (renderer step 2, G-b): drawn at the camera's Viewport size times `scale`, or `height` pixels
/// tall at the Viewport's aspect (a bloom level, whose reach on screen then doesn't change with the frame's size), in
/// `format`, each frame anew.
#[derive(Clone, Debug, PartialEq)]
pub struct Out {
    pub name: String,
    pub scale: f32,
    /// pixels tall, 0 when sized by `scale`
    pub height: u32,
    pub format: TextureFormat,
}

impl Out {
    pub(crate) fn read(v: &Value) -> Result<Out, String> {
        let o = v.as_object().ok_or_else(|| format!("a frame pass's out is {{name, scale | height, format}}, got {v}"))?;
        let name = o.get("name").and_then(Value::as_str).filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).ok_or_else(|| format!("a frame pass's out names its texture in letters, digits and _, got {v}"))?;
        let scale = match o.get("scale") {
            None => 1.0,
            Some(x) => x.as_f64().filter(|s| *s > 0.0 && *s <= 4.0).ok_or_else(|| format!("a frame pass's out scale is a number over 0 and at most 4, got {x}"))? as f32,
        };
        let height = match o.get("height") {
            None => 0,
            Some(_) if o.contains_key("scale") => return Err(format!("a frame pass's out is sized by its scale or its height, not both, got {v}")),
            Some(x) => x.as_u64().filter(|h| (1..=8192).contains(h)).ok_or_else(|| format!("a frame pass's out height is a whole number of pixels from 1 to 8192, got {x}"))? as u32,
        };
        let format = match o.get("format").and_then(Value::as_str).unwrap_or("rgba16float") {
            "rgba16float" => TextureFormat::Rgba16Float,
            "rg16float" => TextureFormat::Rg16Float,
            "r16float" => TextureFormat::R16Float,
            "rgba8unorm" => TextureFormat::Rgba8Unorm,
            // HDR colour in half the bytes, no alpha (Bevy's bloom levels)
            "rg11b10ufloat" => TextureFormat::Rg11b10Ufloat,
            f => return Err(format!("a frame pass's out format is \"rgba16float\", \"rg16float\", \"r16float\", \"rgba8unorm\" or \"rg11b10ufloat\", got {f:?}")),
        };
        Ok(Out { name: name.to_string(), scale, height, format })
    }
}

/// A view whose RaeaGiScreen is a pass's indirect light (`prepare_targets`)
#[derive(Component)]
pub(crate) struct OwnIndirectLight;

/// Each view's pass targets this frame, by name (`prepare_targets`)
#[derive(Component)]
pub struct PassTargets(pub(crate) HashMap<String, CachedTexture>);

/// Every target a pass reads is written by a pass that runs before it (slot by slot, then in the order written), and
/// no two write one name.
pub(crate) fn check_targets(passes: &[Pass]) -> Result<(), String> {
    let mut order: Vec<&Pass> = passes.iter().collect();
    order.sort_by_key(|p| p.at as u8);
    let mut written: Vec<&str> = Vec::new();
    for p in order {
        for r in &p.reads {
            // the main pass's indirect light is there once it has drawn: the traced preset's, else zeros
            if r == INDIRECT_LIGHT && p.at != At::BeforeMain {
                continue;
            }
            if !written.contains(&r.as_str()) {
                return Err(format!("FramePass {}: reads the pass target {r:?}, which no pass before it writes (out: {{name: {r:?}}})", p.name));
            }
        }
        if p.at == At::BeforeMain && p.out.is_none() {
            return Err(format!("FramePass {}: before the main pass the frame isn't drawn: a pass there writes a target (out: {{name}}), {AMBIENT_OCCLUSION:?} for the main pass's ambient occlusion or {INDIRECT_LIGHT:?} for its indirect light", p.name));
        }
        if let Some(o) = &p.out {
            if o.name == AMBIENT_OCCLUSION && (p.at != At::BeforeMain || o.scale != 1.0 || o.height != 0) {
                return Err(format!("FramePass {}: the target {AMBIENT_OCCLUSION:?} is the main pass's ambient occlusion, written at \"before-main\" at scale 1", p.name));
            }
            if o.name == INDIRECT_LIGHT && (p.at != At::BeforeMain || o.scale != 1.0 || o.height != 0 || o.format != TextureFormat::Rgba16Float) {
                return Err(format!("FramePass {}: the target {INDIRECT_LIGHT:?} is the main pass's indirect light, written at \"before-main\" at scale 1 in \"rgba16float\"", p.name));
            }
            if written.contains(&o.name.as_str()) {
                return Err(format!("FramePass {}: two passes write the target {:?}", p.name, o.name));
            }
            written.push(&o.name);
        }
    }
    Ok(())
}

/// Each view's pass targets for this frame, at its Viewport's size times their scale.
/// The main pass reads a written indirect light as raea GI's screen (RaeaGiScreen), which the traced preset then leaves
/// (raea-sys-gi runs after this); a view that no longer writes it has it taken off.
pub fn prepare_targets(mut commands: Commands, views: Query<(Entity, &FramePasses, &ViewTarget, Option<&ExtractedCamera>)>, own: Query<(Entity, Option<&FramePasses>), With<OwnIndirectLight>>, mut cache: ResMut<TextureCache>, device: Res<RenderDevice>) {
    for (e, passes) in &own {
        if !passes.is_some_and(|p| p.writes(INDIRECT_LIGHT)) {
            commands.entity(e).remove::<(OwnIndirectLight, bevy::pbr::RaeaGiScreen)>();
        }
    }
    for (e, passes, target, camera) in &views {
        // (the ambient occlusion is SSAO's texture, not one of these)
        let outs: Vec<&Out> = passes.0.iter().filter_map(|p| p.out.as_ref()).filter(|o| o.name != AMBIENT_OCCLUSION).collect();
        if outs.is_empty() {
            continue;
        }
        let t = target.main_texture();
        let full = camera.and_then(|c| c.physical_viewport_size).unwrap_or(UVec2::new(t.width(), t.height()));
        let mut map = HashMap::new();
        for o in outs {
            let k = if o.height > 0 { o.height as f32 / full.y.max(1) as f32 } else { o.scale };
            let size = (full.as_vec2() * k).round().max(Vec2::ONE).as_uvec2();
            let tex = cache.get(
                &device,
                TextureDescriptor {
                    label: Some("raea_pass_target"),
                    size: Extent3d { width: size.x, height: size.y, depth_or_array_layers: 1 },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: TextureDimension::D2,
                    format: o.format,
                    usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
            );
            if o.name == INDIRECT_LIGHT {
                commands.entity(e).insert((bevy::pbr::RaeaGiScreen(tex.default_view.clone()), OwnIndirectLight));
            }
            map.insert(o.name.clone(), tex);
        }
        commands.entity(e).insert(PassTargets(map));
    }
}

/// A preset's passes less those a project's own replace: one writing a target the project writes too (the project's
/// own ambient occlusion in place of raea's), then any whose target nothing reads any more (but the main pass's own)
pub(crate) fn yield_to(mut preset: Vec<Pass>, project: &[Pass]) -> Vec<Pass> {
    let theirs: Vec<&str> = project.iter().filter_map(|p| p.out.as_ref().map(|o| o.name.as_str())).collect();
    preset.retain(|p| p.out.as_ref().is_none_or(|o| !theirs.contains(&o.name.as_str())));
    loop {
        let read: Vec<String> = preset.iter().chain(project).flat_map(|p| p.reads.clone()).collect();
        let n = preset.len();
        preset.retain(|p| p.out.as_ref().is_none_or(|o| main_reads(&o.name) || read.contains(&o.name)));
        if preset.len() == n {
            return preset;
        }
    }
}

