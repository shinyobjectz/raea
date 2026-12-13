//! raea-render's ray tracing (docs/raytracing.feature): the traced scene (raea-sys-rt's binder) and the path tracer,
//! for a scene whose camera asks for <Pathtracer> or under RAEA_LIGHT=pathtracer. raea-render brings this crate in under
//! its `raytracing` feature and adds it to an engine only when the program asks. raea's real-time traced light is raea
//! GI (raea-sys-rt gi.rs, the traced preset), which needs none of this; Bevy's Solari, its MetalFX denoiser and scaler
//! were deleted (renderer plan R9).

use bevy::prelude::*;

mod solari;
// RAEA_LIGHT: one light path for every camera (docs/realism.feature LT1)
pub mod force;

/// The traced scene and the path tracer, and RAEA_LIGHT's camera override when it names a path.
pub fn add(app: &mut App) {
    app.register_type::<raea_sys_rt::pathtracer::PathtracerSettings>();
    app.add_plugins(bevy::render::extract_component::ExtractComponentPlugin::<raea_sys_rt::pathtracer::PathtracerSettings>::default());
    solari::add(app);
    force::add(app);
}

/// The program asks for the path tracer (a camera's Pathtracer component; `prog` is raea-render's Program), or
/// RAEA_LIGHT forces it.
pub fn wanted(prog: &impl std::fmt::Debug) -> bool {
    force::needs_tracer() || format!("{prog:?}").contains("raea_sys_rt::pathtracer::Pathtracer")
}

/// Whether a camera path-traces this frame (its Pathtracer component, RAEA_LIGHT's forced one included)
pub fn pathtracing(world: &mut World) -> bool {
    world.query::<&raea_sys_rt::pathtracer::Pathtracer>().iter(world).next().is_some()
}

/// The path tracer starts its accumulation again on the next draw (a reference frame of its own, RAEA_LIGHT_SPP,
/// docs/realism.feature LT1; it starts again by itself only when the camera moves).
pub fn restart_pathtracer(world: &mut World) {
    for mut p in world.query::<&mut raea_sys_rt::pathtracer::Pathtracer>().iter_mut(world) {
        p.reset = true;
    }
}

/// The path-traced samples a frame takes (<Pathtracer samples>, RAEA_LIGHT_SPP), its accumulation started again when
/// it's more than one, so the frame before isn't in it
/// raea GI's world cache, for the engine's draw: the updates it takes to warm after a load or a cut (gi::take_warm)
pub use raea_sys_rt::gi;

pub fn fresh_samples(world: &mut World) -> u32 {
    let spp = raea_sys_rt::pathtracer::samples(world);
    if spp > 1 {
        restart_pathtracer(world);
    }
    spp
}

/// A cut to another camera (docs/rerender.feature RR2): the path tracer's history starts again and raea GI's cache
/// warms, so the last shot's light isn't carried into this one.
pub fn cut(world: &mut World) {
    for mut p in world.query::<&mut raea_sys_rt::pathtracer::Pathtracer>().iter_mut(world) {
        p.reset = true;
    }
    if let Some(mut w) = world.get_resource_mut::<raea_sys_rt::gi::Warm>() {
        w.0 = true;
    }
}
