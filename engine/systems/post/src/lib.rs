//! The camera's passes after the scene is drawn, each a function of the frame: the lens (Fisheye, LensDistortion), motion
//! blur, Bevy's depth of field and effect stack patched to keep the frame's alpha, and ink outlines; and the camera row's
//! post-processing (the sky, bloom, fog, the grade, AO and anti-aliasing, volumetric fog) put on the camera frame by frame.
//!
//! Plugins (each module's install, realistic::add): read their camera components and draw in Core3dSystems; cut writes
//! CameraCut in its public set DetectCuts; motion_blur pins FrameCount to Clock. No messages.

use std::collections::BTreeMap;

use bevy::prelude::*;
use raea_core_program::ir::V;
use raea_sys_frame::*;
use raea_sys_frame::bevy_api;

pub mod camera;
pub mod passes;
pub mod lens;
pub mod views;
pub mod motion_blur;
// raea's motion blur: the shutter's own
pub mod shutter;
// a camera that jumps is a cut: history starts again, motion blur waits
pub mod cut;
pub mod dof;
pub mod effect_stack;
pub mod outline;
// raea's temporal filter (docs/realism.feature LT12)
pub mod steady;
// the realistic raster preset (renderer plan R1: RAEA_LIGHT=raster-real)
pub mod realistic;

/// Before plugin installation, request scene bindings for a project pass and GI for cameras that ask for it.
pub fn ask_traced(app: &mut App, prog: &raea_core_program::ir::Program) {
    if prog.spawns.iter().any(|(kind, rows)| kind == "frame_pass" && rows.iter().any(|row| {
        let Some(V::S(source)) = row.get("shader") else { return false };
        serde_json::from_str(source).ok().is_some_and(|spec| raea_sys_framepass::uses_scene(&spec) == Ok(true))
    })) {
        app.insert_resource(raea_sys_rt::gi::ScenePass);
    }
    if !forced_off() && prog.spawns.iter().any(|(kind, rows)| kind == "camera" && rows.iter().any(|r| r.contains_key("traced"))) {
        raea_sys_rt::gi::ask();
    }
}
/// A light path forced by RAEA_LIGHT (raster, raster-real, pathtracer: `raea light check`) with RAEA_GI off: a camera's
/// own `traced` is ignored, so a scene asking for it (or for <SolariLighting>) is measured on the path asked for
pub fn forced_off() -> bool {
    std::env::var("RAEA_LIGHT").is_ok_and(|l| l.starts_with("raster") || l == "pathtracer") && !raea_sys_rt::gi::every()
}
pub mod look;

/// A live scene's camera made before its first 3D part (MSAA off, as a 2D scene's is) multisamples once a frame brings
/// one, as a render's camera does from its load, which sees every frame's rows (#38: kept-mount's cube mounts at frame
/// 10 and had hard edges live). Not one whose row asks for a single-sampled frame (ssao, aa, outline, frame_looks,
/// passes: spawn_camera's rule), not in preview, and not a deferred camera (a ray-traced one): Bevy turns MSAA off
/// on those itself each frame and says so, so this turned it on again every frame, a warning a frame in a render's
/// log and the camera's pipelines made again for nothing. Nor one whose prepasses a pass reads single-sampled
/// (PrepassRead: --aov, RAEA_PASS): turned on under them, a game's --aov was refused at its third frame (#159).
pub fn msaa_for_3d(world: &mut World, has_3d: bool) {
    if !has_3d || preview() {
        return;
    }
    let cams: Vec<Entity> = world.query_filtered::<Entity, With<Camera3d>>().iter(world).collect();
    for e in cams {
        let single = world.resource::<FrameRows>().vals(e).is_none_or(|v| ["ssao", "aa", "outline", "frame_looks", "passes"].iter().any(|k| v.contains_key(*k)))
            || needs_single(world, e);
        let deferred = world.entity(e).contains::<bevy::core_pipeline::prepass::DeferredPrepass>();
        let read = world.entity(e).contains::<raea_sys_compose::passes::PrepassRead>();
        if !single && !deferred && !read && world.get::<Msaa>(e) == Some(&Msaa::Off) {
            world.entity_mut(e).insert(Msaa::default());
        }
    }
}

/// Whether the camera carries a pass Bevy runs single-sampled only (SSAO, TAA), whoever put it on: the realistic
/// preset (<Camera3d realistic>, RAEA_LIGHT=raster-real) or the project's own components. Turned on again under
/// them, SSAO's bind groups were refused at the first frame of a plain `raea render` (B052).
fn needs_single(world: &World, e: Entity) -> bool {
    let c = world.entity(e);
    c.contains::<bevy::pbr::ScreenSpaceAmbientOcclusion>() || c.contains::<bevy::anti_alias::taa::TemporalAntiAliasing>()
}

#[cfg(test)]
mod single {
    use super::*;

    #[test]
    fn a_scene_pass_requests_rays_without_a_traced_camera() {
        let asks = |kind: &str, shader: &str| {
            let row = BTreeMap::from([("shader".into(), V::S(shader.into()))]);
            let mut prog = raea_core_program::ir::Program::default();
            prog.spawns.push((kind.into(), vec![BTreeMap::new(), row]));
            let mut app = App::new();
            ask_traced(&mut app, &prog);
            app.world().contains_resource::<raea_sys_rt::gi::ScenePass>()
        };
        assert!(asks("frame_pass", r#"{"scene":true}"#));
        assert!(!asks("frame_pass", r#"{"scene":false}"#));
        assert!(!asks("frame_pass", r#"{"uniforms":{"scene":true}}"#));
        assert!(!asks("mesh", r#"{"scene":true}"#));
    }

    #[test]
    fn a_camera_with_ssao_keeps_msaa_off() {
        let mut world = World::new();
        let ssao = world.spawn((Camera3d::default(), bevy::pbr::ScreenSpaceAmbientOcclusion::default())).id();
        let taa = world.spawn((Camera3d::default(), bevy::anti_alias::taa::TemporalAntiAliasing::default())).id();
        let plain = world.spawn(Camera3d::default()).id();
        assert!(needs_single(&world, ssao) && needs_single(&world, taa));
        assert!(!needs_single(&world, plain), "a camera without either still gets MSAA");
    }
}

#[cfg(test)]
raea_sys_frame::plugin_test!(true, |app: &mut App| { raea_sys_frame::install(app); app.add_plugins((bevy::post_process::dof::DepthOfFieldPlugin, bevy::post_process::effect_stack::EffectStackPlugin)); },
    (lens::install, effect_stack::install, dof::install, cut::install, look::paint::install, look::look::install, realistic::add, motion_blur::install, steady::install, outline::install));
