//! Which GameObjects carry a ParticleSystem (class 198). The scene hierarchy doesn't list them, but every component
//! starts with a PPtr to its GameObject (release builds have no editor-extension fields before it), so one raw read
//! of each particle system finds its owner.

use std::collections::HashSet;
use unity_rs_core::scene_hierarchy::SceneObjectKey;
use unity_rs_core::serialized::ObjectReference;
use unity_rs_core::studio::Studio;

const PARTICLE_SYSTEM: i32 = 198;

pub fn particle_game_objects(studio: &Studio) -> HashSet<SceneObjectKey> {
    let collection = studio.collection();
    let mut out = HashSet::new();
    for o in studio.objects().filter(|o| o.class_id() == PARTICLE_SYSTEM) {
        let Ok(raw) = o.read_raw(64) else { continue };
        if raw.len() < 12 {
            continue;
        }
        let file_id = i32::from_le_bytes(raw[0..4].try_into().unwrap());
        let path_id = i64::from_le_bytes(raw[4..12].try_into().unwrap());
        let reference = ObjectReference { file_id, path_id };
        if let Ok(Some(r)) = unity_rs_core::scene::resolve_object_reference(collection, o.file_index(), reference) {
            out.insert(SceneObjectKey { file_index: r.file_index, path_id: r.object.path_id });
        }
    }
    out
}
