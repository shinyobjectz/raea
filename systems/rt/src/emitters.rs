//! Every light the scene's surfaces give, for the rays to aim at (docs/realism.feature LT6, D7): each triangle of each
//! instance whose record emits (records.rs), in world space, with the power it sends, so gi.wesl's `emitted` picks
//! emitters by their power and tests one with a shadow ray. A cosine ray alone rarely finds a small bright surface
//! (FLOOR3's lenses, MALL RAT's tube banks: LT4's note), so its light came in blotches.
//!
//! Built in the main world from the meshes' own positions (a mesh kept only on the GPU gives none, and its light still
//! reaches the rays the old way, by a cosine ray's hit), each mesh's triangles read once; rebuilt only when an emitting
//! instance comes, goes, moves or changes its light. Sent to the GPU as gi.wesl's Emitter, 64 bytes a triangle.

use std::sync::Arc;

use bevy::{
    asset::AssetId,
    mesh::{Mesh, PrimitiveTopology, VertexAttributeValues},
    platform::collections::HashMap,
    prelude::*,
    render::{
        extract_resource::ExtractResource,
        render_resource::{Buffer, BufferDescriptor, BufferUsages},
        renderer::{RenderDevice, RenderQueue},
    },
};

/// gi.wesl's Emitter: a corner and its alias table's threshold; two edges and the area; the second edge's w its own
/// power; the radiance it sends (cd/m2, raster's units) and its alias (an index, as bits). After the triangles one more
/// row, whose a.w is the power in all (0: no emitters).
pub type Tri = [f32; 16];

/// the scene's emitting triangles, and how many times they've changed
#[derive(Resource, Default, Clone, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
pub struct Emitters {
    pub tris: Arc<Vec<Tri>>,
    pub version: u64,
}

/// The emitters' buffer, at least one (empty) triangle long so it always binds; total power 0 means none.
#[derive(Resource)]
pub struct EmitterBuf(pub Buffer, u64);

/// one emitting instance: its mesh, its world transform and its light, as they were when last built
type Key = (AssetId<Mesh>, [u32; 16], [u32; 3]);

/// The emitters from this frame's instances: only rebuilt when the emitting ones changed.
pub(crate) fn gather(instances: Res<crate::Instances>, meshes: Res<Assets<Mesh>>, mut local: Local<HashMap<AssetId<Mesh>, Arc<Vec<[Vec3; 3]>>>>, mut last: Local<Vec<Key>>, mut out: ResMut<Emitters>) {
    let now: Vec<(AssetId<Mesh>, Mat4, Vec3)> = instances.0.iter().filter(|(.., r)| r[4] + r[5] + r[6] > 0.0).map(|(id, m, _, r)| (*id, *m, Vec3::new(r[4], r[5], r[6]))).collect();
    let keys: Vec<Key> = now.iter().map(|(id, m, l)| (*id, m.to_cols_array().map(f32::to_bits), l.to_array().map(f32::to_bits))).collect();
    if keys == *last {
        return;
    }
    let mut tris: Vec<Tri> = Vec::new();
    let mut total = 0.0f32;
    for (id, m, light) in &now {
        let Some(local) = local.get(id).cloned().or_else(|| {
            let t = Arc::new(triangles(meshes.get(*id)?)?);
            local.insert(*id, t.clone());
            Some(t)
        }) else {
            continue;
        };
        let lum = light.dot(Vec3::new(0.2126, 0.7152, 0.0722));
        for [a, b, c] in local.iter() {
            let (a, b, c) = (m.transform_point3(*a), m.transform_point3(*b), m.transform_point3(*c));
            let (e1, e2) = (b - a, c - a);
            let area = e1.cross(e2).length() * 0.5;
            let power = area * lum;
            if power <= 0.0 {
                continue;
            }
            total += power;
            tris.push([a.x, a.y, a.z, 0.0, e1.x, e1.y, e1.z, area, e2.x, e2.y, e2.z, power, light.x, light.y, light.z, 0.0]);
        }
    }
    // picked by power in one look (gi.wesl `pick`): each slot's threshold and alias
    let table = alias(&tris.iter().map(|t| t[11]).collect::<Vec<_>>());
    for (t, (p, a)) in tris.iter_mut().zip(table) {
        t[3] = p;
        t[15] = f32::from_bits(a);
    }
    let mut trailer = [0.0f32; 16];
    trailer[3] = total;
    tris.push(trailer);
    *last = keys;
    out.tris = Arc::new(tris);
    out.version += 1;
    if std::env::var_os("RAEA_RT_DEBUG").is_some() {
        eprintln!("raea rt: {} emitting instances, {} triangles, power {total:.1}", now.len(), out.tris.len() - 1);
    }
}

/// Vose's alias table for picking by weight in one look: slot i keeps i when a uniform fraction is under its threshold,
/// else its alias. Each slot's share of 1/n splits between itself and one heavier slot.
fn alias(w: &[f32]) -> Vec<(f32, u32)> {
    let n = w.len();
    let total: f64 = w.iter().map(|x| *x as f64).sum();
    if n == 0 || total <= 0.0 {
        return vec![(1.0, 0); n];
    }
    let mut p: Vec<f64> = w.iter().map(|x| *x as f64 * n as f64 / total).collect();
    let mut out = vec![(1.0f32, 0u32); n];
    let (mut small, mut large): (Vec<usize>, Vec<usize>) = (0..n).partition(|i| p[*i] < 1.0);
    while let (Some(s), Some(&l)) = (small.pop(), large.last()) {
        out[s] = (p[s] as f32, l as u32);
        p[l] -= 1.0 - p[s];
        if p[l] < 1.0 {
            large.pop();
            small.push(l);
        }
    }
    for i in small.into_iter().chain(large) {
        out[i] = (1.0, i as u32);
    }
    out
}

/// a mesh's triangles in its own space, where it keeps its positions on the CPU as a triangle list
pub(crate) fn triangles(mesh: &Mesh) -> Option<Vec<[Vec3; 3]>> {
    if mesh.primitive_topology() != PrimitiveTopology::TriangleList {
        return None;
    }
    let Some(VertexAttributeValues::Float32x3(p)) = mesh.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
    let ix: Vec<usize> = match mesh.indices() {
        Some(i) => i.iter().collect(),
        None => (0..p.len()).collect(),
    };
    Some(ix.chunks_exact(3).filter(|t| t.iter().all(|i| *i < p.len())).map(|t| [Vec3::from(p[t[0]]), Vec3::from(p[t[1]]), Vec3::from(p[t[2]])]).collect())
}

/// The emitters onto the GPU when they've changed (a new buffer when they've outgrown the old one).
pub(crate) fn upload(mut commands: Commands, emitters: Option<Res<Emitters>>, held: Option<Res<EmitterBuf>>, device: Res<RenderDevice>, queue: Res<RenderQueue>) {
    let Some(e) = emitters else { return };
    if held.as_ref().is_some_and(|h| h.1 == e.version) {
        return;
    }
    // no emitters gathered yet: the trailer alone, power 0
    let none: [Tri; 1] = [[0.0; 16]];
    let tris: &[Tri] = if e.tris.is_empty() { &none } else { &e.tris };
    let bytes: Vec<u8> = tris.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
    let buf = match held {
        Some(h) if h.0.size() == bytes.len() as u64 => h.0.clone(),
        _ => device.create_buffer(&BufferDescriptor { label: Some("raea rt emitters"), size: bytes.len() as u64, usage: BufferUsages::STORAGE | BufferUsages::COPY_DST, mapped_at_creation: false }),
    };
    queue.write_buffer(&buf, 0, &bytes);
    commands.insert_resource(EmitterBuf(buf, e.version));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_quad_s_triangles_from_its_indices() {
        let mut m = Mesh::new(PrimitiveTopology::TriangleList, bevy::asset::RenderAssetUsages::default());
        m.insert_attribute(Mesh::ATTRIBUTE_POSITION, vec![[0.0f32, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [0.0, 1.0, 0.0]]);
        m.insert_indices(bevy::mesh::Indices::U32(vec![0, 1, 2, 0, 2, 3]));
        let t = triangles(&m).unwrap();
        assert_eq!(t.len(), 2);
        assert_eq!(t[1][2], Vec3::new(0.0, 1.0, 0.0));
    }

    #[test]
    fn the_alias_table_picks_by_weight() {
        let w = [1.0, 0.0, 3.0, 6.0, 0.5];
        let t = alias(&w);
        // each slot's chance: its own threshold over n, plus every slot whose alias it is
        let n = w.len() as f32;
        let total: f32 = w.iter().sum();
        for k in 0..w.len() {
            let mut got = 0.0;
            for (i, (p, a)) in t.iter().enumerate() {
                if i == k {
                    got += p / n;
                }
                if *a as usize == k && i != k {
                    got += (1.0 - p) / n;
                }
            }
            assert!((got - w[k] / total).abs() < 1e-5, "slot {k}: {got} against {}", w[k] / total);
        }
    }
}
