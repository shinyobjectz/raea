//! raea (renderer PT2): the binder's scene for shaders that trace it themselves (SCENE_SOFT, trace.wesl), where the
//! hardware's TLASes would be: an upper tree over this binder's live slots, each its slot as the record trace_ray hands
//! back (instance_custom_data) and its ray mask, over the mesh trees raea's own scene keeps (bvh.rs, from rt's instance
//! list, which holds see-through meshes too). Made again when a slot's mesh, transform or mask changes, or the mesh
//! trees are rebuilt.
use super::RaytracingSceneBindings;
use crate::bvh::{write_top, Bvh};
use bevy::asset::AssetId;
use bevy::ecs::system::{Local, Res, ResMut};
use bevy::math::{Mat4, Vec4};
use bevy::mesh::Mesh;
use bevy::render::render_resource::{Buffer, BufferId};
use bevy::render::renderer::{RenderDevice, RenderQueue};

/// What the upper tree was last made of: each slot, its mesh, its transform's rows and mask; and the mesh trees' buffer
#[derive(Default)]
pub struct Held {
    key: Vec<(u32, AssetId<Mesh>, [f32; 12], u8)>,
    meshes: Option<BufferId>,
    top: Option<Buffer>,
}

pub fn prepare_soft_scene(bvh: Option<Res<Bvh>>, device: Res<RenderDevice>, queue: Res<RenderQueue>, mut bindings: ResMut<RaytracingSceneBindings>, mut held: Local<Held>) {
    let (true, Some(bvh)) = (bindings.soft, bvh) else { return };
    static CALLS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let call = CALLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let mut key: Vec<_> = bindings.instances.drawable().collect();
    key.sort_unstable_by_key(|k| k.0);
    let missing = key.iter().filter(|(_, mesh, ..)| !bvh.placed.contains_key(mesh)).count();
    if missing > 0 {
        crate::debug_once(&format!("scene soft: {missing} of {} slots have no mesh tree in raea's own scene, left out", key.len()));
    }
    if key == held.key && held.meshes == Some(bvh.meshes.id()) && held.top.is_some() {
        return;
    }
    if std::env::var_os("RAEA_RT_TRACE").is_some() {
        let changed = key.iter().filter(|k| !held.key.contains(k)).count();
        let masks: std::collections::BTreeMap<u8, usize> = key.iter().fold(Default::default(), |mut m, k| { *m.entry(k.3).or_default() += 1; m });
        for k in key.iter().filter(|k| !held.key.contains(k)).take(300) {
            let was = held.key.iter().find(|h| h.0 == k.0);
            eprintln!("raea rt trace: update {call}: slot {} mesh {:?} mask {} at ({:.3}, {:.3}, {:.3}) was {:?}", k.0, k.1, k.3, k.2[3], k.2[7], k.2[11], was.map(|h| (h.1 == k.1, h.3, h.2[3], h.2[7], h.2[11])));
        }
        eprintln!("raea rt trace: update {call}: soft top: {} slots, {changed} new or changed, {missing} missing, meshes buffer changed {}, masks {masks:?}", key.len(), held.meshes != Some(bvh.meshes.id()));
    }
    // a slot's rows: the world-from-local affine's three rows (GpuTransform)
    let items: Vec<_> = key
        .iter()
        .filter_map(|(slot, mesh, r, mask)| {
            let world = Mat4::from_cols(Vec4::new(r[0], r[4], r[8], 0.0), Vec4::new(r[1], r[5], r[9], 0.0), Vec4::new(r[2], r[6], r[10], 0.0), Vec4::new(r[3], r[7], r[11], 1.0));
            Some((*bvh.placed.get(mesh)?, world, *slot, *mask as u32))
        })
        .collect();
    let top = write_top(&items, held.top.take(), "raea scene soft top", &device, &queue);
    let ids = Some((top.id(), bvh.meshes.id()));
    if bindings.soft_scene.as_ref().map(|(t, m)| (t.id(), m.id())) != ids {
        bindings.bind_groups.cached = [None, None];
    }
    bindings.soft_scene = Some((top.clone(), bvh.meshes.clone()));
    held.top = Some(top);
    held.key = key;
    held.meshes = Some(bvh.meshes.id());
    crate::debug_once(&format!("scene soft: upper tree over {} slots", items.len()));
}
