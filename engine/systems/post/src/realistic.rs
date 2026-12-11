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
//! RAEA_LIGHT=raster-real puts it on every 3D camera, Solari and the path tracer taken off as RAEA_LIGHT=raster does
//! (raea-render-raytrace's force.rs), so `raea light check` measures it beside raster on unedited scenes;
//! RAEA_LIGHT=raster-real:ssao+ssr+taa puts on only the parts named (PARTS), so each part can be measured alone. What a
//! scene already has (its own bloom, AO or anti-aliasing) is kept.

use bevy::anti_alias::smaa::{Smaa, SmaaPreset};
use bevy::anti_alias::taa::TemporalAntiAliasing;
use bevy::pbr::{ContactShadows, DefaultOpaqueRendererMethod, ScreenSpaceAmbientOcclusion, ScreenSpaceAmbientOcclusionQualityLevel, ScreenSpaceReflections};
use bevy::post_process::bloom::Bloom;
use bevy::prelude::*;

/// RAEA_LIGHT (docs/realism.feature LT1), read once: the light path every camera is put on whatever the composition
/// asks, if it names one. raea-render-raytrace's force.rs reads it here too.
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

/// The preset on every 3D camera and light when RAEA_LIGHT asks for it; otherwise nothing
pub fn add(app: &mut App) {
    let Some(parts) = parts() else { return };
    eprintln!("raea: the realistic raster preset on every camera ({}): RAEA_LIGHT (raea-sys-post realistic.rs)", parts.join(", "));
    if on("ssr") {
        app.insert_resource(DefaultOpaqueRendererMethod::deferred());
    }
    app.add_systems(PreUpdate, (cameras, lights));
}

/// The preset's camera components
#[derive(Component)]
pub struct Realistic;

fn cameras(mut cmd: Commands, q: Query<Entity, (With<Camera3d>, Without<Realistic>)>) {
    for e in &q {
        let mut c = cmd.entity(e);
        c.insert((Realistic, Msaa::Off));
        if on("ssao") {
            c.insert_if_new(ScreenSpaceAmbientOcclusion { quality_level: ScreenSpaceAmbientOcclusionQualityLevel::High, ..default() });
        }
        if on("contact") {
            c.insert_if_new(ContactShadows::default());
        }
        if on("ssr") {
            c.insert_if_new(ScreenSpaceReflections::default());
        }
        if on("bloom") {
            c.insert_if_new(Bloom::NATURAL);
        }
        if on("taa") {
            c.insert_if_new(TemporalAntiAliasing::default());
        } else if on("smaa") {
            c.insert_if_new(Smaa { preset: SmaaPreset::High });
        }
    }
}

/// Every light's shadow map on, and its contact shadows with the contact part (set once: a light already casting them
/// isn't touched, so it isn't marked changed each frame)
fn lights(mut point: Query<&mut PointLight>, mut spot: Query<&mut SpotLight>, mut sun: Query<&mut DirectionalLight>) {
    let contact = on("contact");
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
