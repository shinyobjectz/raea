//! The realistic raster preset (renderer plan R1, ~/.claude/plans/renderer-one-path.md): what Bevy's raster path has
//! toward realism that measured closer to the path tracer, on a 3D camera at once. Ambient occlusion at high quality
//! darkens where things meet, and natural bloom; SMAA, as AO can't multisample; and every light casts shadows.
//!
//! Measured part by part against the path tracer (`raea light check`, RMSE): AO took the whiteout trailer
//! room from 7.68 to 6.67, where raster lights the room with an unoccluded sky; bloom helped on every scene. Contact
//! shadows and screen-space reflections stay parts, off by default: contact shadows darkened the sunroom (raster has
//! no bounced light, so it is already a stop too dark there), and SSR reflected the trailer's glare (7.88) and its
//! rough reflections flickered unless TAA settled them, which cost the sunroom 0.04. They are worth another look once
//! raster has bounced light (the plan's R3).
//!
//! `<Camera3d realistic>` puts it on that camera (ssao, bloom, smaa: the measured candidate), the camera row's
//! `realistic` taken on and off by camera.rs's groups like the other post effects. RAEA_LIGHT=raster-real puts it on every 3D camera, Solari and the path tracer taken off as RAEA_LIGHT=raster does
//! (raea-runtime-render-raytrace's force.rs), so `raea light check` measures it beside raster on unedited scenes;
//! RAEA_LIGHT=raster-real:ssao+ssr+taa puts on only the parts named (PARTS), so each part can be measured alone. What a
//! scene already has (its own bloom, AO or anti-aliasing) is kept.

use bevy::anti_alias::smaa::{Smaa, SmaaPreset};
use bevy::anti_alias::taa::TemporalAntiAliasing;
use bevy::pbr::{ContactShadows, DefaultOpaqueRendererMethod, ScreenSpaceAmbientOcclusion, ScreenSpaceReflections};
use bevy::post_process::bloom::Bloom;
use bevy::prelude::*;

/// RAEA_LIGHT (docs/realism.feature LT1), read once: the light path every camera is put on whatever the composition
/// asks, if it names one. raea-runtime-render-raytrace's force.rs reads it here too.
pub fn light() -> Option<&'static str> {
    static ON: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    ON.get_or_init(|| std::env::var("RAEA_LIGHT").ok().filter(|v| !v.is_empty())).as_deref()
}

/// The preset's parts, as RAEA_LIGHT=raster-real:PART+PART names them
pub const PARTS: [&str; 6] = ["ssao", "contact", "ssr", "bloom", "taa", "smaa"];
/// The parts plain RAEA_LIGHT=raster-real puts on
const PRESET: [&str; 3] = ["ssao", "bloom", "smaa"];

/// The parts RAEA_LIGHT asks for, or None when it doesn't ask for the preset (a part it names that isn't one is said
/// once and left out)
pub fn parts() -> Option<&'static [&'static str]> {
    static ON: std::sync::OnceLock<Option<Vec<&'static str>>> = std::sync::OnceLock::new();
    ON.get_or_init(|| {
        let named = match light()?.strip_prefix("raster-real")? {
            "" => return Some(PRESET.to_vec()),
            rest => rest.strip_prefix(':')?,
        };
        let mut on = Vec::new();
        for p in named.split('+') {
            if PARTS.contains(&p) {
                on.push(p);
            } else {
                eprintln!("raea: {p} isn't a part of the realistic preset ({}); left out", PARTS.join(", "));
            }
        }
        Some(on)
    })
    .as_deref()
}

/// Whether RAEA_LIGHT asks for the preset on every camera
pub fn forced() -> bool {
    parts().is_some()
}

fn on(part: &str) -> bool {
    parts().unwrap_or_default().contains(&part)
}

/// The preset's systems: on every 3D camera when RAEA_LIGHT asks for it, and every light's shadows on while any
/// camera has the preset (RAEA_LIGHT's or a `<Camera3d realistic>`'s, `camera_on`)
pub fn add(app: &mut App) {
    app.add_systems(PreUpdate, lights.run_if(any_with_component::<Realistic>));
    let Some(parts) = parts() else { return };
    eprintln!("raea: the realistic raster preset on every camera ({}): RAEA_LIGHT (raea-sys-post realistic.rs)", parts.join(", "));
    if on("ssr") {
        app.insert_resource(DefaultOpaqueRendererMethod::deferred());
    }
    app.add_systems(PreUpdate, cameras.before(lights));
}

/// A camera with the preset on, and which of its components the preset put there (in `put`'s order: ssao, contact,
/// ssr, bloom, taa, smaa), so taking it off leaves a scene's own
#[derive(Component)]
pub struct Realistic {
    added: [bool; 6],
}

/// The preset's `parts` on the camera `e`: each part's component where the camera hasn't one of its own
fn put(world: &mut World, e: Entity, parts: &[&str]) {
    let has = |w: &World, f: fn(&EntityRef) -> bool| f(&w.entity(e));
    let want = |p: &str| parts.contains(&p);
    let taa = want("taa");
    let added = [
        want("ssao") && !has(world, |c| c.contains::<ScreenSpaceAmbientOcclusion>()),
        want("contact") && !has(world, |c| c.contains::<ContactShadows>()),
        want("ssr") && !has(world, |c| c.contains::<ScreenSpaceReflections>()),
        want("bloom") && !has(world, |c| c.contains::<Bloom>()),
        taa && !has(world, |c| c.contains::<TemporalAntiAliasing>()),
        !taa && want("smaa") && !has(world, |c| c.contains::<Smaa>()),
    ];
    // put on again after another group took some of its parts off: what it put before stays its own
    let had = world.get::<Realistic>(e).map_or([false; 6], |r| r.added);
    let mut c = world.entity_mut(e);
    c.insert((Realistic { added: std::array::from_fn(|i| added[i] || had[i]) }, Msaa::Off));
    if added[1] {
        c.insert(ContactShadows::default());
    }
    if added[2] {
        c.insert(ScreenSpaceReflections::default());
    }
    // bloom draws in HDR before the tone curve (Bevy's Bloom requires Hdr, and the preset's had it on)
    if added[3] {
        c.insert(bevy::camera::Hdr);
    }
    if added[4] {
        c.insert(TemporalAntiAliasing::default());
    }
    if added[5] {
        c.insert(Smaa { preset: SmaaPreset::High });
    }
    // screen-space reflections read the deferred G-buffer: opaque materials drawn deferred (every camera's, as
    // RAEA_LIGHT's ssr part has them)
    if added[2] {
        world.insert_resource(DefaultOpaqueRendererMethod::deferred());
    }
    // ambient occlusion and bloom: raea's own passes in place of Bevy's SSAO and bloom (renderer step 2, G-d;
    // raea-sys-framepass builtin.rs), with what an earlier put of the preset added
    if added[0] || added[3] {
        let mut passes = Vec::new();
        if added[0] || had[0] {
            passes.extend(raea_sys_framepass::builtin::ambient_occlusion(world));
        }
        if added[3] || had[3] {
            passes.extend(raea_sys_framepass::builtin::bloom(world));
        }
        raea_sys_framepass::put(world, e, raea_sys_framepass::PresetPasses(passes)).unwrap_or_else(|e| panic!("the realistic preset's passes: {e}"));
    }
}

/// `<Camera3d realistic>` (the camera row's `realistic`, raea-sys-post camera.rs): the preset RAEA_LIGHT=raster-real
/// measures (ssao, bloom, smaa) on this camera, or the parts it names ("bloom+smaa", PARTS)
pub fn camera_on(world: &mut World, e: Entity, vals: &std::collections::BTreeMap<String, raea_core_program::ir::V>) {
    let Some(v) = vals.get("realistic") else { return };
    if world.get::<Realistic>(e).is_some() {
        return;
    }
    let parts = camera_parts(v);
    put(world, e, &parts);
    world.entity_mut(e).insert(Parts(parts));
}

/// The parts a camera row's `realistic` names: all of PRESET for `true`, else its "+"-joined names (the SDK refuses
/// any not in PARTS; one that isn't is said and left out)
fn camera_parts(v: &raea_core_program::ir::V) -> Vec<&'static str> {
    match v {
        raea_core_program::ir::V::S(s) => s
            .split('+')
            .filter_map(|p| {
                let found = PARTS.iter().find(|k| **k == p).copied();
                if found.is_none() {
                    eprintln!("raea: {p} isn't a part of the realistic preset ({}); left out", PARTS.join(", "));
                }
                found
            })
            .collect(),
        _ => PRESET.to_vec(),
    }
}

/// The parts a `<Camera3d realistic>` named, which `refill` puts back
#[derive(Component)]
pub struct Parts(Vec<&'static str>);

/// The preset's parts put back on a camera that has it, after a frame's change to another group (a shot with its own
/// AO or anti-aliasing, and the next without) took them off with its own: camera.rs's `sync`
pub fn refill(world: &mut World, e: Entity) {
    if world.get::<Realistic>(e).is_none() {
        return;
    }
    let parts = world.get::<Parts>(e).map_or_else(|| parts().unwrap_or(&PRESET).to_vec(), |p| p.0.clone());
    put(world, e, &parts);
}

/// The preset taken off a camera: the components it put there (a scene's own stay)
pub fn camera_off(world: &mut World, e: Entity) {
    let Some(r) = world.get::<Realistic>(e) else { return };
    let added = r.added;
    let mut c = world.entity_mut(e);
    c.remove::<(Realistic, Parts)>();
    if added[1] {
        c.remove::<ContactShadows>();
    }
    if added[2] {
        c.remove::<ScreenSpaceReflections>();
    }
    if added[4] {
        c.remove::<TemporalAntiAliasing>();
    }
    if added[5] {
        c.remove::<Smaa>();
    }
    if added[0] || added[3] {
        raea_sys_framepass::put(world, e, raea_sys_framepass::PresetPasses::default()).unwrap_or_else(|e| panic!("the realistic preset taken off: {e}"));
    }
}

/// RAEA_LIGHT's preset on every 3D camera without it
fn cameras(world: &mut World) {
    let Some(parts) = parts() else { return };
    let new: Vec<Entity> = world.query_filtered::<Entity, (With<Camera3d>, Without<Realistic>)>().iter(world).collect();
    for e in new {
        put(world, e, parts);
    }
}

/// Every light's shadow map on, and its contact shadows with the contact part (RAEA_LIGHT's or a camera's; set once: a
/// light already casting them isn't touched, so it isn't marked changed each frame)
fn lights(named: Query<&Parts>, mut point: Query<&mut PointLight>, mut spot: Query<&mut SpotLight>, mut sun: Query<&mut DirectionalLight>) {
    let contact = on("contact") || named.iter().any(|p| p.0.contains(&"contact"));
    macro_rules! cast {
        ($q:ident) => {
            for mut l in &mut $q {
                if !l.shadow_maps_enabled || (contact && !l.contact_shadows_enabled) {
                    l.shadow_maps_enabled = true;
                    l.contact_shadows_enabled |= contact;
                }
            }
        };
    }
    cast!(point);
    cast!(spot);
    cast!(sun);
}
