//! Each 3D camera's passes said in the order they run, raea's built-ins and the project's own frame passes in one list
//! (renderer plan step 2, G1), when it first draws and again whenever the list changes (a shot that turns bloom on).
//! Bevy 0.20's render graph is the Core3d schedule, each built-in drawn for the cameras carrying its component, so the
//! list is the camera's components, placed in Core3d's order: 0 Prepass, 1 before the main pass, 2 the main pass, 3
//! after it, 4 EarlyPostProcess, 5-8 PostProcess (before bloom, bloom and after, the tone curve, after it).

use std::collections::HashMap;

use bevy::anti_alias::{contrast_adaptive_sharpening::ContrastAdaptiveSharpening, fxaa::Fxaa, smaa::Smaa, taa::TemporalAntiAliasing};
use bevy::core_pipeline::prepass::{DeferredPrepass, DepthPrepass, MotionVectorPrepass, NormalPrepass};
use bevy::core_pipeline::tonemapping::Tonemapping;
use bevy::light::VolumetricFog;
use bevy::pbr::{ContactShadows, ScreenSpaceAmbientOcclusion, ScreenSpaceReflections};
use bevy::post_process::{bloom::Bloom, dof::DepthOfField, motion_blur::MotionBlur};
use bevy::prelude::*;
use raea_sys_framepass::{At, FramePasses};

/// Whether a camera has a pass on
type Has = fn(&EntityRef) -> bool;

/// The built-in passes: what turns each on, its name in the list, its slot
const BUILT_INS: [(Has, &str, u8); 25] = [
    (|c| c.contains::<DepthPrepass>(), "depth prepass", 0),
    (|c| c.contains::<NormalPrepass>(), "normal prepass", 0),
    (|c| c.contains::<MotionVectorPrepass>(), "motion prepass", 0),
    (|c| c.contains::<DeferredPrepass>(), "deferred g-buffer", 0),
    (ssao_runs, "ssao", 1),
    (|c| c.contains::<raea_sys_gi::GiScreen>(), "gi", 1),
    (|_| true, "main", 2),
    (|c| c.contains::<raea_sys_rt::pathtracer::Pathtracer>(), "pathtracer", 2),
    (|c| c.contains::<ScreenSpaceReflections>(), "ssr", 2),
    (|c| c.contains::<ContactShadows>(), "contact shadows", 2),
    (|c| c.contains::<DistanceFog>(), "distance fog", 2),
    (|c| c.contains::<raea_sys_fog::froxel::FroxelFog>(), "froxel fog", 2),
    (|c| c.contains::<VolumetricFog>(), "volumetric fog", 3),
    (|c| c.contains::<raea_sys_fog::half::HalfFog>(), "half fog", 3),
    (|c| c.contains::<TemporalAntiAliasing>(), "taa", 4),
    (|c| c.contains::<raea_sys_post::steady::Steady>(), "steady", 4),
    (|c| c.contains::<raea_sys_post::outline::InkOutline>(), "outline", 4),
    (|c| c.contains::<raea_sys_post::shutter::Shutter>(), "shutter", 5),
    (|c| c.contains::<MotionBlur>(), "motion blur", 5),
    (|c| c.contains::<Bloom>(), "bloom", 5),
    (|c| c.contains::<DepthOfField>(), "dof", 5),
    (|c| c.get::<Tonemapping>().is_some_and(|t| *t != Tonemapping::None), "tonemap", 7),
    (|c| c.contains::<raea_sys_post::lens::Lens>(), "lens", 8),
    (|c| c.contains::<Smaa>(), "smaa", 8),
    (|c| c.contains::<Fxaa>() || c.contains::<ContrastAdaptiveSharpening>(), "fxaa/sharpen", 8),
];

/// SSAO's own pass runs: the camera has SSAO and no project pass draws its ambient occlusion in SSAO's place
fn ssao_runs(c: &EntityRef) -> bool {
    c.contains::<ScreenSpaceAmbientOcclusion>() && !c.contains::<bevy::pbr::RaeaOwnAmbientOcclusion>()
}

/// The slot a project's frame pass runs in: after-main among the passes after the main pass, before-tonemap just before
/// the tone curve, after-tonemap just after it
fn slot(at: At) -> u8 {
    match at {
        At::BeforeMain => 1,
        At::AfterMain => 3,
        At::BeforeTonemap => 6,
        At::AfterTonemap => 7,
    }
}

/// The camera's passes in order, "a > b > c"
pub fn list(cam: &EntityRef) -> String {
    let mut on: Vec<(u8, usize, String)> = BUILT_INS.iter().enumerate().filter(|(_, (has, ..))| has(cam)).map(|(i, (_, n, s))| (*s, i, n.to_string())).collect();
    if let Some(ps) = cam.get::<FramePasses>() {
        // after the built-ins of their slot (after-tonemap's after the tone curve), in the order written
        // a preset's own (raea's ambient occlusion) by name, the project's by theirs in brackets (its slot and place,
        // after_main_1, where it has none)
        let preset = cam.get::<raea_sys_framepass::PresetPasses>().map_or(0, |p| p.0.len());
        on.extend(ps.0.iter().enumerate().map(|(i, p)| (slot(p.at), 100 + i, if i < preset { p.name.clone() } else { format!("[{}]", p.name) })));
    }
    on.sort();
    on.into_iter().map(|(.., n)| n).collect::<Vec<_>>().join(" > ")
}

/// Says each active 3D camera's passes when they first draw and whenever they change
fn say(cams: Query<(EntityRef, &Camera), With<Camera3d>>, mut said: Local<HashMap<Entity, String>>) {
    for (c, cam) in &cams {
        if !cam.is_active {
            continue;
        }
        let now = list(&c);
        if said.get(&c.id()) != Some(&now) {
            eprintln!("raea: camera {} passes: {now}", c.id());
            said.insert(c.id(), now);
        }
    }
}

pub fn install(app: &mut App) {
    app.add_systems(Last, say);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cameras_passes_are_said_in_the_order_core3d_runs_them() {
        let mut w = World::new();
        let e = w.spawn((Tonemapping::TonyMcMapface, Bloom::NATURAL, ScreenSpaceAmbientOcclusion::default(), Smaa::default())).id();
        // SSAO's required prepasses come with it, and are said
        assert_eq!(list(&w.entity(e)), "depth prepass > normal prepass > ssao > main > bloom > tonemap > smaa");
        let bare = w.spawn(Tonemapping::None).id();
        assert_eq!(list(&w.entity(bare)), "main");
    }
}
