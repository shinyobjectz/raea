//! `<Camera3d passes>` (renderer plan step 2, G1): the built-in passes a camera keeps, by name. A built-in left out is
//! taken off the camera whatever its preset or its own components put on (the realistic preset's SSAO, a <Bloom>,
//! tone mapping), and a project's own passes (<FramePass>, <Compute>) always stay, so an agent removes a built-in by
//! leaving it out and replaces one by leaving it out and adding its own pass at that slot. Without the prop a camera
//! keeps what its preset puts on. The main pass and the prepasses a pass reads always run.

use std::collections::BTreeMap;

use bevy::prelude::*;
use raea_core_program::ir::V;

/// The built-ins a camera can keep or leave out, by the names its pass list prints.
pub const BUILTINS: [&str; 11] = ["ssao", "contact", "ssr", "bloom", "taa", "smaa", "fxaa", "dof", "fog", "gi", "tonemap"];

/// The built-ins `vals` (the camera's row) leaves out of its `builtins` (the `passes` prop joined by `+`) taken off the camera `e`.
pub fn keep(world: &mut World, e: Entity, vals: &BTreeMap<String, V>) {
    let Some(V::S(list)) = vals.get("builtins") else { return };
    let kept: Vec<&str> = list.split('+').filter(|n| !matches!(*n, "" | "none")).collect();
    if let Some(bad) = kept.iter().find(|n| !BUILTINS.contains(n)) {
        static SAID: std::sync::Once = std::sync::Once::new();
        SAID.call_once(|| eprintln!("raea: <Camera3d passes> has no built-in pass {bad:?} (the built-ins: {})", BUILTINS.join(", ")));
    }
    let off = |n: &str| !kept.contains(&n);
    let mut c = world.entity_mut(e);
    // ssao: a scene's own <AmbientOcclusion> (Bevy's) and the preset's (raea's passes); a project's own ambient
    // occlusion pass keeps SSAO's texture, which it draws into
    if off("ssao") && !c.contains::<bevy::pbr::RaeaOwnAmbientOcclusion>() {
        c.remove::<bevy::pbr::ScreenSpaceAmbientOcclusion>();
    }
    if off("contact") {
        c.remove::<bevy::pbr::ContactShadows>();
    }
    if off("ssr") {
        c.remove::<bevy::pbr::ScreenSpaceReflections>();
    }
    if off("bloom") {
        c.remove::<bevy::post_process::bloom::Bloom>();
    }
    if off("taa") {
        c.remove::<(bevy::anti_alias::taa::TemporalAntiAliasing, bevy::render::camera::TemporalJitter)>();
    }
    if off("smaa") {
        c.remove::<bevy::anti_alias::smaa::Smaa>();
    }
    if off("fxaa") {
        c.remove::<bevy::anti_alias::fxaa::Fxaa>();
    }
    if off("dof") {
        c.remove::<bevy::post_process::dof::DepthOfField>();
    }
    if off("fog") {
        c.remove::<DistanceFog>();
    }
    if off("gi") {
        c.remove::<raea_sys_rt::gi::Traced>();
    }
    if off("tonemap") {
        c.insert(bevy::core_pipeline::tonemapping::Tonemapping::None);
    }
    // the realistic preset's ambient occlusion and bloom, raea's passes: each part's left out
    let preset = world.get::<raea_sys_framepass::PresetPasses>(e).map(|p| p.0.clone()).unwrap_or_default();
    let left: Vec<_> = preset.iter().filter(|p| raea_sys_framepass::builtin::part(&p.name).is_none_or(|k| !off(k))).cloned().collect();
    if left.len() != preset.len() {
        raea_sys_framepass::put(world, e, raea_sys_framepass::PresetPasses(left)).unwrap_or_else(|e| panic!("<Camera3d passes>: {e}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_built_in_left_out_is_taken_off_and_one_named_stays() {
        let mut w = World::new();
        let e = w.spawn((bevy::pbr::ScreenSpaceAmbientOcclusion::default(), bevy::post_process::bloom::Bloom::default())).id();
        let vals = BTreeMap::from([("builtins".to_string(), V::S("bloom+tonemap".into()))]);
        keep(&mut w, e, &vals);
        assert!(w.get::<bevy::pbr::ScreenSpaceAmbientOcclusion>(e).is_none());
        assert!(w.get::<bevy::post_process::bloom::Bloom>(e).is_some());
        assert!(w.get::<bevy::core_pipeline::tonemapping::Tonemapping>(e).is_none());
    }

    #[test]
    fn without_passes_nothing_changes() {
        let mut w = World::new();
        let e = w.spawn(bevy::pbr::ScreenSpaceAmbientOcclusion::default()).id();
        keep(&mut w, e, &BTreeMap::new());
        assert!(w.get::<bevy::pbr::ScreenSpaceAmbientOcclusion>(e).is_some());
    }
}
