//! The realistic raster preset (renderer plan R1, ~/.claude/plans/renderer-one-path.md): what Bevy's raster path has
//! toward realism, on a 3D camera at once. Ambient occlusion at high quality and contact shadows darken where things
//! meet; screen-space reflections show the room in its glossy surfaces, which needs the opaque materials drawn
//! deferred; natural bloom; SMAA, as AO and the deferred pass can't multisample; and every light casts shadows, with
//! contact shadows where its map is too coarse.
//!
//! RAEA_LIGHT=raster-real puts it on every 3D camera, Solari and the path tracer taken off as RAEA_LIGHT=raster does
//! (raea-render-raytrace's force.rs), so `raea light check` measures it beside raster on unedited scenes. What a scene
//! already has (its own bloom, AO or anti-aliasing) is kept.

use bevy::anti_alias::smaa::{Smaa, SmaaPreset};
use bevy::pbr::{ContactShadows, DefaultOpaqueRendererMethod, ScreenSpaceAmbientOcclusion, ScreenSpaceAmbientOcclusionQualityLevel, ScreenSpaceReflections};
use bevy::post_process::bloom::Bloom;
use bevy::prelude::*;

/// RAEA_LIGHT (docs/realism.feature LT1), read once: the light path every camera is put on whatever the composition
/// asks, if it names one. raea-render-raytrace's force.rs reads it here too.
pub fn light() -> Option<&'static str> {
    static ON: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    ON.get_or_init(|| std::env::var("RAEA_LIGHT").ok().filter(|v| !v.is_empty())).as_deref()
}

/// Whether RAEA_LIGHT asks for the preset on every camera
pub fn forced() -> bool {
    light() == Some("raster-real")
}

/// The preset on every 3D camera and light when RAEA_LIGHT=raster-real; otherwise nothing
pub fn add(app: &mut App) {
    if !forced() {
        return;
    }
    eprintln!("raea: the realistic raster preset on every camera: RAEA_LIGHT=raster-real (raea-sys-post realistic.rs)");
    app.insert_resource(DefaultOpaqueRendererMethod::deferred());
    app.add_systems(PreUpdate, (cameras, lights));
}

/// The preset's camera components
#[derive(Component)]
pub struct Realistic;

fn cameras(mut cmd: Commands, q: Query<Entity, (With<Camera3d>, Without<Realistic>)>) {
    for e in &q {
        let ao = ScreenSpaceAmbientOcclusion { quality_level: ScreenSpaceAmbientOcclusionQualityLevel::High, ..default() };
        cmd.entity(e).insert((Realistic, Msaa::Off)).insert_if_new((ao, ContactShadows::default(), ScreenSpaceReflections::default(), Bloom::NATURAL, Smaa { preset: SmaaPreset::High }));
    }
}

/// Every light's shadow map and contact shadows on (set once: a light already casting both isn't touched, so it isn't
/// marked changed each frame)
fn lights(mut point: Query<&mut PointLight>, mut spot: Query<&mut SpotLight>, mut sun: Query<&mut DirectionalLight>) {
    macro_rules! cast {
        ($q:ident) => {
            for mut l in &mut $q {
                if !l.shadow_maps_enabled || !l.contact_shadows_enabled {
                    l.shadow_maps_enabled = true;
                    l.contact_shadows_enabled = true;
                }
            }
        };
    }
    cast!(point);
    cast!(spot);
    cast!(sun);
}
