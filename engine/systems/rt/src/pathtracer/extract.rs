use super::{prepare::PathtracerAccumulationTexture, Pathtracer};
use bevy::camera::Camera;
use bevy::ecs::{
    entity::EntityHashMap,
    system::{Commands, Local, ResMut},
};
use bevy::render::{sync_world::RenderEntity, MainWorld};
use bevy::transform::components::GlobalTransform;

// raea: `reset` is one-shot, as SolariLighting's is (realtime/extract.rs): cleared in the main world once it's
// extracted. It stayed set, so a cut under the path tracer (raea-runtime-render-raytrace `cut`) restarted its accumulation
// on every frame after it, and a reference never converged (docs/realism.feature LT1).
// raea: the camera restarts the accumulation when it has moved, its transform's value against the one last extracted,
// not when its transform was written: a composition that sets its camera every update (a game's, whose camera is
// computed from the frame) wrote the same transform each sample of a frame, so every sample restarted it, and
// whiteout's trailer room was a 1-sample reference at 512 samples (the renderer benchmark's first baseline)
pub fn extract_pathtracer(mut main_world: ResMut<MainWorld>, mut commands: Commands, mut last: Local<EntityHashMap<GlobalTransform>>) {
    let mut cameras_3d = main_world.query::<(
        RenderEntity,
        &Camera,
        &GlobalTransform,
        Option<&mut Pathtracer>,
    )>();
    for (entity, camera, global_transform, pathtracer) in cameras_3d.iter_mut(&mut main_world) {
        let mut entity_commands = commands
            .get_entity(entity)
            .expect("Camera entity wasn't synced.");
        if let Some(mut pathtracer) = pathtracer
            && camera.is_active
        {
            let mut extracted = pathtracer.clone();
            extracted.reset |= last.insert(entity, *global_transform) != Some(*global_transform);
            entity_commands.insert(extracted);
            pathtracer.reset = false;
        } else {
            last.remove(&entity);
            entity_commands.remove::<(Pathtracer, PathtracerAccumulationTexture)>();
        }
    }
}
