//! The scene as the GPU's ray tracer sees it (wgpu's ray queries; on Apple silicon the hardware's): a BLAS a mesh,
//! built from the mesh's own vertex and index buffers where Bevy keeps them, and a TLAS of every visible, opaque mesh
//! instance each frame. Shadows traced against the real geometry, not a shadow map or the screen: raea-render's passes.rs's `sun`
//! (how much of the sun's disc each point sees) and `sky` (how much of its hemisphere is open) read it.
//! Glass and other see-through materials stay out of it, so the sun and the sky reach through windows.
//! Only built when a traced pass is asked for (passes::wanted), and only where the device has ray queries.

// traced ambient occlusion, the TLAS's first reader; raealism's world probes (RAEA_GI=1, docs/realism.feature LT2)
pub mod gi;
// <Pathtracer>'s samples and media, read by raea-sys-fog and the render (docs/nobuild.feature NB1a)
pub mod pathtracer;
// raealism's world cache: a hash grid of the light on the surfaces rays hit (LT3); its layout read by raea-sys-gi
pub mod cache;
// the sun's far shadow map, past the last cascade (RAEA_SUN_FAR, LT21)
pub mod far;
// what a hit sees: each instance's averaged albedo and emission (LT4's first tier)
pub mod records;
// every emitting triangle, for the rays to aim at by its power (LT6)
pub mod emitters;
pub mod traced_ao;
// a traced pass's GPU time, read back a frame later (raealism's and the far sun's stats)
mod timer;

/// Every traced pass asked for: traced AO (RAEA_TRACED_AO), raealism's probes (RAEA_GI), the sun's far shadow map
/// (RAEA_SUN_FAR). Nothing when none is.
pub fn passes(app: &mut App) {
    for install in [traced_ao::install as fn(&mut App), gi::install, far::install] {
        install(app);
    }
}

use std::sync::Arc;

use bevy::{
    asset::AssetId,
    camera::visibility::InheritedVisibility,
    mesh::{Mesh, Mesh3d, PrimitiveTopology},
    platform::collections::HashMap,
    prelude::*,
    render::{
        extract_resource::{ExtractResource, ExtractResourcePlugin},
        mesh::{
            allocator::{MeshAllocator, MeshAllocatorSettings},
            RenderMesh,
        },
        render_asset::ExtractedAssets,
        render_resource::*,
        renderer::{RenderDevice, RenderQueue},
        Render, RenderApp, RenderSystems,
    },
};

/// Every visible opaque mesh instance (its mesh and world transform), from the main world each frame.
#[derive(Resource, Default, Clone, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
struct Instances(Vec<(AssetId<Mesh>, Mat4, u8, records::Record)>);

/// an instance's ray mask: every instance has ALL; CASTS where it casts shadows (no NotShadowCaster), which is all a
/// sun ray tests, so a film's shadow-only stand-ins and its non-casting walls shade the sun as its shadow maps do
pub const CASTS: u8 = 1;
pub const ALL: u8 = 2;

/// The sun: the direction to it, from the first directional light that casts shadows.
#[derive(Resource, Default, Clone, Copy, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
pub struct Sun(pub Vec3);

/// a BLAS a mesh, and how many batches have been built (a mesh changed keeps its id, so the TLAS knows by this)
#[derive(Resource, Default)]
struct Blases(HashMap<AssetId<Mesh>, Blas>, u64);

/// The ray scene's CPU cost so far, for raealism's stats (gi.rs `report`; LT2): microseconds and calls of `gather`
/// (the main world's instance list), `build_tlas` and `build_blas` (counted only when it builds), in that order.
pub(crate) static CPU_US: [std::sync::atomic::AtomicU64; 6] = [const { std::sync::atomic::AtomicU64::new(0) }; 6];
fn spent(k: usize, since: std::time::Instant) {
    CPU_US[2 * k].fetch_add(since.elapsed().as_micros() as u64, std::sync::atomic::Ordering::Relaxed);
    CPU_US[2 * k + 1].fetch_add(1, std::sync::atomic::Ordering::Relaxed);
}

/// The TLAS, for the traced passes to bind: one kept from frame to frame (LT3), rebuilt only when the instances change.
#[derive(Resource)]
pub struct Scene(pub Tlas);

/// Each TLAS instance's record (records.rs), at its custom index: 32 bytes each, room for as many as the TLAS
#[derive(Resource)]
pub struct Records(pub Buffer);

/// How many times the TLAS was built and how many instances it last held, for raealism's stats (gi.rs `report`)
pub(crate) static TLAS_BUILT: [std::sync::atomic::AtomicU64; 2] = [const { std::sync::atomic::AtomicU64::new(0) }; 2];

/// What the kept TLAS holds: each instance's BLAS (its mesh), its transform as the TLAS takes it, and its mask; and how
/// many instances it has room for
#[derive(Default)]
struct Held {
    instances: Vec<(AssetId<Mesh>, [f32; 12], u8)>,
    room: u32,
    /// Blases' batch count it was built against
    batches: u64,
    /// the records last written (Records), in the TLAS's order, and their buffer
    records: Vec<records::Record>,
    record_buf: Option<Buffer>,
    /// how many TLAS slots the last build filled (instances, then merged cells)
    slots: usize,
    /// builds still owed after a change: a TLAS built once, in the frame its BLASes were built, traced as empty on the
    /// Mac (11-24: a still scene's every ray missed; a moving one, rebuilt each frame, was fine), so a change is built
    /// again on the next frames
    again: u8,
}

/// A traced pass's reach from its variable, in metres, if the variable is set: its number when over `least`, else `or`.
pub(crate) fn reach(var: &str, least: f32, or: f32) -> Option<f32> {
    let v = std::env::var(var).ok()?;
    Some(v.parse::<f32>().ok().filter(|r| *r > least).unwrap_or(or))
}

pub fn install(app: &mut App) {
    // (once, whether a traced pass or traced AO asked first)
    if app.world().contains_resource::<Instances>() {
        return;
    }
    app.init_resource::<Instances>().init_resource::<Sun>().init_resource::<emitters::Emitters>().init_resource::<Split>().init_resource::<Cells>().add_plugins((ExtractResourcePlugin::<Instances>::default(), ExtractResourcePlugin::<Sun>::default(), ExtractResourcePlugin::<emitters::Emitters>::default(), ExtractResourcePlugin::<Split>::default(), ExtractResourcePlugin::<Cells>::default())).add_systems(PostUpdate, (gather, emitters::gather, overlap, split, cells).chain().after(bevy::transform::TransformSystems::Propagate));
    let Some(render) = app.get_sub_app_mut(RenderApp) else { return };
    // the meshes' buffers as BLAS inputs (set before any mesh is allocated)
    if let Some(mut s) = render.world_mut().get_resource_mut::<MeshAllocatorSettings>() {
        s.extra_buffer_usages |= BufferUsages::BLAS_INPUT;
    } else {
        render.world_mut().insert_resource(MeshAllocatorSettings { extra_buffer_usages: BufferUsages::BLAS_INPUT, ..default() });
    }
    render.init_resource::<Blases>().init_resource::<CellBlases>().add_systems(
        Render,
        (
            build_blas.in_set(RenderSystems::PrepareResources),
            build_tlas.in_set(RenderSystems::PrepareResources).after(build_blas),
            emitters::upload.in_set(RenderSystems::PrepareResources),
        ),
    );
}

/// see-through: a base colour less than opaque, or transmitting (the glass in the windows). Not by alpha mode: raea's
/// opaque materials are drawn premultiplied at alpha 1.
fn see_through(m: &StandardMaterial) -> bool {
    m.base_color.alpha() < 0.99 || m.specular_transmission > 0.0 || m.diffuse_transmission > 0.0
}

#[allow(clippy::too_many_arguments)]
fn gather(
    meshes: Query<(&Mesh3d, &GlobalTransform, &InheritedVisibility, Option<&MeshMaterial3d<StandardMaterial>>, Has<bevy::light::NotShadowCaster>)>,
    lights: Query<(&DirectionalLight, &GlobalTransform)>,
    mats: Res<Assets<StandardMaterial>>,
    images: Res<Assets<Image>>,
    mut means: Local<HashMap<AssetId<Image>, Vec3>>,
    mut instances: ResMut<Instances>,
    mut sun: ResMut<Sun>,
) {
    let t0 = std::time::Instant::now();
    instances.0.clear();
    for (mesh, t, vis, mat, no_shadow) in &meshes {
        let mat = mat.and_then(|m| mats.get(&m.0));
        if !vis.get() || mat.is_some_and(see_through) {
            continue;
        }
        let rec = mat.map_or(records::STAND_IN, |m| records::record(m, &images, &mut means));
        instances.0.push((mesh.id(), t.to_matrix(), if no_shadow { ALL } else { ALL | CASTS }, rec));
    }
    if let Some((_, t)) = lights.iter().find(|(l, _)| l.shadow_maps_enabled).or_else(|| lights.iter().next()) {
        sun.0 = t.back().as_vec3();
    }
    spent(0, t0);
    if std::env::var_os("RAEA_RT_DEBUG").is_some() {
        let all: Vec<_> = lights.iter().map(|(l, t)| (l.shadow_maps_enabled, t.back().as_vec3())).collect();
        let skipped = meshes.iter().filter(|(_, _, v, m, _)| v.get() && m.and_then(|m| mats.get(&m.0)).is_some_and(see_through)).count();
        eprintln!("raea rt: directional lights (shadows, to light) {all:?}; see-through skipped {skipped}; hidden {}", meshes.iter().filter(|(_, _, v, _, _)| !v.get()).count());
        for (_, _, v, m, _) in &meshes {
            if let Some(m) = m.and_then(|m| mats.get(&m.0)).filter(|m| v.get() && see_through(m)) {
                eprintln!("raea rt: see-through: alpha_mode {:?} base alpha {} transmission {}", m.alpha_mode, m.base_color.alpha(), m.specular_transmission);
            }
        }
    }
}

/// a BLAS for each mesh in the scene that lacks one (a mesh changed or gone loses its own first): triangle lists, indexed
/// or not, with positions first in the vertex, built from the GPU's copy where Bevy keeps it. Asked of every instance,
/// not only of meshes extracted this frame: one extracted before its buffers were placed is picked up later.
fn build_blas(
    mut blases: ResMut<Blases>,
    mut cell_blases: ResMut<CellBlases>,
    cells: Option<Res<Cells>>,
    instances: Option<Res<Instances>>,
    split: Option<Res<Split>>,
    extracted: Res<ExtractedAssets<RenderMesh>>,
    meshes: Res<bevy::render::render_asset::RenderAssets<RenderMesh>>,
    alloc: Res<MeshAllocator>,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
) {
    if !device.features().contains(WgpuFeatures::EXPERIMENTAL_RAY_QUERY) {
        return;
    }
    let t0 = std::time::Instant::now();
    for id in extracted.removed.iter().chain(extracted.modified.iter()) {
        blases.0.remove(id);
    }
    // the merged cells, all again when they've changed: a BLAS each, a geometry for each piece it holds
    if let Some(cells) = cells.as_ref().filter(|c| c.version != cell_blases.0) {
        let mut made = Vec::new();
        for c in cells.cells.iter() {
            let bytes: Vec<u8> = c.verts.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
            let buf = device.create_buffer(&BufferDescriptor { label: Some("raea rt cell triangles"), size: bytes.len().max(4) as u64, usage: BufferUsages::BLAS_INPUT | BufferUsages::COPY_DST, mapped_at_creation: false });
            queue.write_buffer(&buf, 0, &bytes);
            let sizes: Vec<BlasTriangleGeometrySizeDescriptor> = c.geoms.iter().map(|(_, n, _)| BlasTriangleGeometrySizeDescriptor { vertex_format: VertexFormat::Float32x3, vertex_count: *n, index_format: None, index_count: None, flags: AccelerationStructureGeometryFlags::OPAQUE }).collect();
            let blas = device.wgpu_device().create_blas(
                &CreateBlasDescriptor { label: Some("raea rt cell"), flags: AccelerationStructureFlags::PREFER_FAST_TRACE, update_mode: AccelerationStructureUpdateMode::Build },
                BlasGeometrySizeDescriptors::Triangles { descriptors: sizes.clone() },
            );
            made.push((blas, buf, sizes));
        }
        let entries: Vec<_> = made
            .iter()
            .zip(cells.cells.iter())
            .map(|((blas, buf, sizes), c)| BlasBuildEntry {
                blas,
                geometry: BlasGeometries::TriangleGeometries(
                    sizes.iter().zip(&c.geoms).map(|(size, (first, ..))| BlasTriangleGeometry { size, vertex_buffer: buf, first_vertex: *first, vertex_stride: 12, index_buffer: None, first_index: None, transform_buffer: None, transform_buffer_offset: None }).collect(),
                ),
            })
            .collect();
        if !entries.is_empty() {
            let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt cells") });
            enc.build_acceleration_structures(&entries, &[]);
            queue.submit([enc.finish()]);
        }
        drop(entries);
        cell_blases.0 = cells.version;
        cell_blases.1 = made.into_iter().map(|(b, ..)| b).collect();
        blases.1 += 1;
    }
    let Some(instances) = instances else { return };
    let mut wanted: Vec<AssetId<Mesh>> = instances.0.iter().map(|(id, ..)| *id).filter(|id| !blases.0.contains_key(id)).collect();
    wanted.sort_unstable();
    wanted.dedup();
    let mut made = Vec::new();
    // meshes whose long triangles were split (`split`): their own position buffers, unindexed
    let mut own: Vec<(AssetId<Mesh>, Buffer, BlasTriangleGeometrySizeDescriptor)> = Vec::new();
    for id in wanted {
        let debug = std::env::var_os("RAEA_RT_DEBUG").is_some();
        if let Some(p) = split.as_ref().and_then(|s| s.0.get(&id)) {
            let bytes: Vec<u8> = p.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
            let buf = device.create_buffer(&BufferDescriptor { label: Some("raea rt split triangles"), size: bytes.len() as u64, usage: BufferUsages::BLAS_INPUT | BufferUsages::COPY_DST, mapped_at_creation: false });
            queue.write_buffer(&buf, 0, &bytes);
            let size = BlasTriangleGeometrySizeDescriptor { vertex_format: VertexFormat::Float32x3, vertex_count: p.len() as u32, index_format: None, index_count: None, flags: AccelerationStructureGeometryFlags::OPAQUE };
            let blas = device.wgpu_device().create_blas(
                &CreateBlasDescriptor { label: Some("raea rt blas (split)"), flags: AccelerationStructureFlags::PREFER_FAST_TRACE, update_mode: AccelerationStructureUpdateMode::Build },
                BlasGeometrySizeDescriptors::Triangles { descriptors: vec![size.clone()] },
            );
            blases.0.insert(id, blas);
            if debug { eprintln!("raea rt: BLAS {id:?}: {} triangles, its long ones split", p.len() / 3) }
            own.push((id, buf, size));
            continue;
        }
        let Some(mesh) = meshes.get(id) else {
            if debug { eprintln!("raea rt: {id:?} has no RenderMesh") }
            continue;
        };
        // indexed or not (raea's own shapes come unindexed)
        let Some(v) = alloc.mesh_vertex_slice(&id) else {
            if debug { eprintln!("raea rt: {id:?} has no vertex slice") }
            continue;
        };
        let ix = mesh.index_format().and_then(|f| alloc.mesh_index_slice(&id).map(|ix| (ix, f)));
        if mesh.indexed() && ix.is_none() {
            continue;
        }
        let traceable = mesh.primitive_topology() == PrimitiveTopology::TriangleList && mesh.layout.0.attribute_ids().first() == Some(&Mesh::ATTRIBUTE_POSITION.id);
        if !traceable || v.range.is_empty() || ix.as_ref().is_some_and(|(ix, _)| ix.range.is_empty()) {
            if debug { eprintln!("raea rt: {id:?} not traceable: {:?} first {:?}", mesh.primitive_topology(), mesh.layout.0.attribute_ids().first()) }
            continue;
        }
        let size = BlasTriangleGeometrySizeDescriptor {
            vertex_format: Mesh::ATTRIBUTE_POSITION.format,
            vertex_count: v.range.len() as u32,
            index_format: ix.as_ref().map(|(_, f)| *f),
            index_count: ix.as_ref().map(|(ix, _)| ix.range.len() as u32),
            flags: AccelerationStructureGeometryFlags::OPAQUE,
        };
        let blas = device.wgpu_device().create_blas(
            &CreateBlasDescriptor { label: Some("raea rt blas"), flags: AccelerationStructureFlags::PREFER_FAST_TRACE, update_mode: AccelerationStructureUpdateMode::Build },
            BlasGeometrySizeDescriptors::Triangles { descriptors: vec![size.clone()] },
        );
        blases.0.insert(id, blas);
        if debug { eprintln!("raea rt: BLAS {id:?}: {} vertices from {}, {:?} indices, stride {}", v.range.len(), v.range.start, ix.as_ref().map(|(i, f)| (i.range.start, i.range.len(), *f)), mesh.layout.0.layout().array_stride) }
        made.push((id, v, ix, size, mesh.layout.0.layout().array_stride));
    }
    if made.is_empty() && own.is_empty() {
        return;
    }
    let mut entries: Vec<_> = made
        .iter()
        .map(|(id, v, ix, size, stride)| BlasBuildEntry {
            blas: &blases.0[id],
            geometry: BlasGeometries::TriangleGeometries(vec![BlasTriangleGeometry {
                size,
                vertex_buffer: v.buffer,
                first_vertex: v.range.start,
                vertex_stride: *stride,
                index_buffer: ix.as_ref().map(|(ix, _)| -> &wgpu::Buffer { ix.buffer }),
                first_index: ix.as_ref().map(|(ix, _)| ix.range.start),
                transform_buffer: None,
                transform_buffer_offset: None,
            }]),
        })
        .collect();
    entries.extend(own.iter().map(|(id, buf, size)| BlasBuildEntry {
        blas: &blases.0[id],
        geometry: BlasGeometries::TriangleGeometries(vec![BlasTriangleGeometry { size, vertex_buffer: buf, first_vertex: 0, vertex_stride: 12, index_buffer: None, first_index: None, transform_buffer: None, transform_buffer_offset: None }]),
    }));
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt blas") });
    enc.build_acceleration_structures(&entries, &[]);
    queue.submit([enc.finish()]);
    blases.1 += 1;
    spent(2, t0);
}

/// The TLAS: every instance whose mesh has a BLAS. One is kept (LT3): built again only when an instance came, went,
/// moved or changed its mask, so a still scene costs a comparison a frame; made anew only when it runs out of room,
/// with half as much again to spare. Each instance's custom index is its place in the list, where LT4's record table
/// will keep what a hit on it sees.
fn build_tlas(mut commands: Commands, instances: Option<Res<Instances>>, blases: Res<Blases>, cells: Option<Res<Cells>>, cell_blases: Res<CellBlases>, scene: Option<ResMut<Scene>>, mut held: Local<Held>, device: Res<RenderDevice>, queue: Res<RenderQueue>) {
    let Some(instances) = instances else { return };
    if !device.features().contains(WgpuFeatures::EXPERIMENTAL_RAY_QUERY) {
        return;
    }
    let t0 = std::time::Instant::now();
    // the instances whose mesh has its BLAS built, and those still waiting for one
    let (mut with, mut without) = (Vec::new(), Vec::new());
    for i in &instances.0 {
        if blases.0.contains_key(&i.0) { with.push(i) } else { without.push(i) }
    }
    let now: Vec<(AssetId<Mesh>, [f32; 12], u8)> = with.iter().map(|(id, m, mask, _)| (*id, m.transpose().to_cols_array()[..12].try_into().unwrap(), *mask)).collect();
    let mut recs: Vec<records::Record> = with.iter().map(|(.., r)| *r).collect();
    // the merged cells after them, each at the custom index of its first piece's record, its pieces' records in turn
    let mut cell_slots: Vec<(usize, u32, u8)> = Vec::new();
    if let Some(cells) = cells.as_ref().filter(|c| c.version == cell_blases.0) {
        for (k, c) in cells.cells.iter().enumerate() {
            cell_slots.push((k, recs.len() as u32, c.mask));
            recs.extend(c.geoms.iter().map(|(.., r)| *r));
        }
    }
    if std::env::var_os("RAEA_RT_DEBUG").is_some() {
        for (id, ..) in without {
            eprintln!("raea rt: no BLAS for {id:?}");
        }
    }
    // the records in the TLAS's order, written when they change: a material can change with no instance moving
    if held.records != recs || held.record_buf.is_none() {
        if held.record_buf.as_ref().is_none_or(|b| b.size() / 32 < recs.len() as u64) {
            let n = (recs.len() * 3 / 2).max(64) as u64;
            let b = device.create_buffer(&BufferDescriptor { label: Some("raea rt records"), size: n * 32, usage: BufferUsages::STORAGE | BufferUsages::COPY_DST, mapped_at_creation: false });
            commands.insert_resource(Records(b.clone()));
            held.record_buf = Some(b);
        }
        let bytes: Vec<u8> = recs.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
        if let (false, Some(b)) = (bytes.is_empty(), held.record_buf.as_ref()) {
            queue.write_buffer(b, 0, &bytes);
        }
        held.records = recs;
    }
    let changed = scene.is_none() || now != held.instances || held.batches != blases.1;
    if changed {
        held.again = 2;
    } else if held.again == 0 && std::env::var_os("RAEA_RT_REBUILD").is_none() {
        spent(1, t0);
        return;
    } else {
        held.again = held.again.saturating_sub(1);
    }
    // out of room (or the first): a new TLAS, half as much again as now
    let mut made = None;
    let total = now.len() + cell_slots.len();
    if scene.is_none() || total as u32 > held.room {
        held.room = (total as u32 * 3 / 2).max(64);
        made = Some(device.wgpu_device().create_tlas(&CreateTlasDescriptor { label: Some("raea rt tlas"), flags: AccelerationStructureFlags::PREFER_FAST_TRACE, update_mode: AccelerationStructureUpdateMode::Build, max_instances: held.room }));
    }
    let mut scene = scene;
    let (tlas, was) = match (made.as_mut(), scene.as_deref_mut()) {
        (Some(t), _) => (t, 0),
        (None, Some(s)) => (&mut s.0, held.slots),
        (None, None) => return,
    };
    // each slot this frame's instance, or empty where last frame's list was longer
    const IDENTITY: [f32; 12] = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0];
    for i in 0..total.max(was) {
        *tlas.get_mut_single(i).unwrap() = if let Some((id, t, mask)) = now.get(i) {
            Some(TlasInstance::new(&blases.0[id], *t, i as u32, *mask))
        } else {
            cell_slots.get(i - now.len()).map(|(k, custom, mask)| TlasInstance::new(&cell_blases.1[*k], IDENTITY, *custom, *mask))
        };
    }
    held.slots = total;
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt tlas") });
    enc.build_acceleration_structures(&[], [&*tlas]);
    queue.submit([enc.finish()]);
    spent(1, t0);
    TLAS_BUILT[0].fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    TLAS_BUILT[1].store(now.len() as u64, std::sync::atomic::Ordering::Relaxed);
    if std::env::var_os("RAEA_RT_DEBUG").is_some() {
        eprintln!("raea rt: {} instances, {} with a BLAS ({} BLAS)", instances.0.len(), now.len(), blases.0.len());
        for (id, t, mask) in now.iter().take(8) {
            eprintln!("raea rt:   {id:?} mask {mask} at ({:.2}, {:.2}, {:.2}) row0 ({:.2}, {:.2}, {:.2})", t[3], t[7], t[11], t[0], t[1], t[2]);
        }
    }
    held.instances = now;
    held.batches = blases.1;
    if let Some(t) = made {
        commands.insert_resource(Scene(t));
    }
}

/// RAEA_RT_AABB=1: once, at the 60th frame, how the instances' world boxes overlap: a ray's cost grows with how many
/// instance boxes it enters, and meshes baked in world space at the origin can each span the whole set
fn overlap(q: Query<(&bevy::camera::primitives::Aabb, &GlobalTransform, &Mesh3d)>, cams: Query<&GlobalTransform, With<Camera3d>>, meshes: Res<Assets<Mesh>>, mut n: Local<u32>) {
    *n += 1;
    if *n != 60 || std::env::var_os("RAEA_RT_AABB").is_none() {
        return;
    }
    let boxes: Vec<(Vec3, Vec3, String)> = q
        .iter()
        .map(|(b, t, m)| {
            let (c, h) = (Vec3::from(b.center), Vec3::from(b.half_extents));
            let mut lo = Vec3::splat(f32::MAX);
            let mut hi = Vec3::splat(f32::MIN);
            for k in 0..8 {
                let corner = c + h * Vec3::new(if k & 1 == 0 { -1.0 } else { 1.0 }, if k & 2 == 0 { -1.0 } else { 1.0 }, if k & 4 == 0 { -1.0 } else { 1.0 });
                let w = t.transform_point(corner);
                lo = lo.min(w);
                hi = hi.max(w);
            }
            (lo, hi, format!("{:?}", m.0.id()))
        })
        .collect();
    let mut by_size: Vec<&(Vec3, Vec3, String)> = boxes.iter().collect();
    by_size.sort_by(|a, b| (b.1 - b.0).length().total_cmp(&(a.1 - a.0).length()));
    eprintln!("raea rt aabb: {} boxes; largest:", boxes.len());
    for (lo, hi, id) in by_size.iter().take(15) {
        eprintln!("raea rt aabb:   {:.1} m  {lo:.1} .. {hi:.1}  {id}", (*hi - *lo).length());
    }
    // at the camera, and at each box's centre: how many boxes hold it
    let inside = |p: Vec3| boxes.iter().filter(|(lo, hi, _)| p.cmpge(*lo).all() && p.cmple(*hi).all()).count();
    for c in cams.iter() {
        eprintln!("raea rt aabb: the camera at {:.1} is inside {} boxes", c.translation(), inside(c.translation()));
        // the floor and the ceiling around it, out to 6 m, where its shading points and shadow rays are
        let mut around: Vec<usize> = Vec::new();
        for x in -6..=6 {
            for z in -6..=6 {
                for y in [0.05f32, 1.0, 3.0] {
                    around.push(inside(c.translation() * Vec3::new(1.0, 0.0, 1.0) + Vec3::new(x as f32, y, z as f32)));
                }
            }
        }
        around.sort();
        eprintln!("raea rt aabb: points within 6 m of it: median {} boxes, p90 {}, max {}", around[around.len() / 2], around[around.len() * 9 / 10], around[around.len() - 1]);
        let near = c.translation() * Vec3::new(1.0, 0.0, 1.0);
        for (lo, hi, id) in boxes.iter().filter(|(lo, hi, _)| (near + Vec3::Y * 0.05).cmpge(*lo - 6.0).all() && (near + Vec3::Y * 0.05).cmple(*hi + 6.0).all()) {
            let mesh = q.iter().find(|(_, _, m)| format!("{:?}", m.0.id()) == *id).and_then(|(_, _, m)| meshes.get(&m.0));
            let tris = mesh.map(|m| m.indices().map_or(0, |i| i.len() / 3));
            // how long its triangles' longest edges are: a BVH can't part long thin ones
            let edges = mesh.and_then(|m| {
                let Some(bevy::mesh::VertexAttributeValues::Float32x3(p)) = m.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
                let ix: Vec<usize> = m.indices()?.iter().collect();
                let mut e: Vec<f32> = ix.chunks_exact(3).map(|t| {
                    let [a, b, c] = [Vec3::from(p[t[0]]), Vec3::from(p[t[1]]), Vec3::from(p[t[2]])];
                    a.distance(b).max(b.distance(c)).max(c.distance(a))
                }).collect();
                e.sort_by(f32::total_cmp);
                (!e.is_empty()).then(|| (e[e.len() / 2], e[e.len() * 9 / 10], e[e.len() - 1], e.iter().filter(|x| **x > 4.0).count()))
            });
            eprintln!("raea rt aabb:   near: {:.1} m {lo:.1} .. {hi:.1} tris {tris:?} edge median/p90/max/over 4 m {edges:.2?} {id}", (*hi - *lo).length());
        }
    }
    let mut counts: Vec<usize> = boxes.iter().map(|(lo, hi, _)| inside((*lo + *hi) * 0.5)).collect();
    counts.sort();
    if !counts.is_empty() {
        eprintln!("raea rt aabb: boxes holding a box's centre: median {}, p90 {}, max {}", counts[counts.len() / 2], counts[counts.len() * 9 / 10], counts[counts.len() - 1]);
    }
}

/// Meshes with long triangles, as triangle lists (positions, unindexed) whose every edge is at most RAEA_RT_SPLIT metres
/// (2 by default; 0 leaves them whole): build_blas makes their BLASes from these. A BVH can't part long thin triangles
/// (MALL RAT's store: a third of a mesh's 25k triangles over 4 m, wall strips 67 m long), so every ray near one tests it;
/// 11-24 a shadow ray there cost 300 times one in the unit scene. Only meshes kept on the CPU; a hit reads only its
/// instance's record and distance, so the split copy traces the same.
#[derive(Resource, Default, Clone, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
pub struct Split(pub Arc<HashMap<AssetId<Mesh>, Arc<Vec<[f32; 3]>>>>);

fn split(instances: Res<Instances>, meshes: Res<Assets<Mesh>>, mut seen: Local<HashMap<AssetId<Mesh>, usize>>, mut out: ResMut<Split>) {
    let long = std::env::var("RAEA_RT_SPLIT").ok().and_then(|v| v.parse::<f32>().ok()).unwrap_or(2.0);
    if long <= 0.0 {
        return;
    }
    let mut add: Vec<(AssetId<Mesh>, Arc<Vec<[f32; 3]>>)> = Vec::new();
    for (id, ..) in &instances.0 {
        let Some(mesh) = meshes.get(*id) else { continue };
        let n = mesh.count_vertices();
        if seen.get(id) == Some(&n) {
            continue;
        }
        seen.insert(*id, n);
        if let Some(t) = emitters::triangles(mesh).and_then(|t| split_long(&t, long)) {
            add.push((*id, Arc::new(t)));
        }
    }
    if !add.is_empty() {
        let mut map = (*out.0).clone();
        if std::env::var_os("RAEA_RT_DEBUG").is_some() {
            eprintln!("raea rt: {} meshes' long triangles split to {long} m", add.len());
        }
        map.extend(add);
        out.0 = Arc::new(map);
    }
}

/// a triangle list with every edge at most `long`, each long triangle halved at its longest edge until it fits (its
/// winding kept); None when none is long. Gives up (None) past 8 times the triangles, rather than flood the BLAS.
fn split_long(tris: &[[Vec3; 3]], long: f32) -> Option<Vec<[f32; 3]>> {
    let edge = |[a, b, c]: &[Vec3; 3]| a.distance(*b).max(b.distance(*c)).max(c.distance(*a));
    if !tris.iter().any(|t| edge(t) > long) {
        return None;
    }
    let cap = tris.len() * 8 + 4096;
    let mut out: Vec<[f32; 3]> = Vec::with_capacity(tris.len() * 3);
    let mut stack: Vec<[Vec3; 3]> = Vec::new();
    for t in tris {
        stack.push(*t);
        while let Some([a, b, c]) = stack.pop() {
            let (ab, bc, ca) = (a.distance(b), b.distance(c), c.distance(a));
            if ab.max(bc).max(ca) <= long {
                out.extend([a.to_array(), b.to_array(), c.to_array()]);
                if out.len() / 3 > cap {
                    return None;
                }
            } else if ab >= bc && ab >= ca {
                let m = (a + b) * 0.5;
                stack.extend([[a, m, c], [m, b, c]]);
            } else if bc >= ca {
                let m = (b + c) * 0.5;
                stack.extend([[a, b, m], [a, m, c]]);
            } else {
                let m = (c + a) * 0.5;
                stack.extend([[a, b, m], [m, b, c]]);
            }
        }
    }
    Some(out)
}

#[cfg(test)]
mod split_tests {
    use super::*;

    #[test]
    fn a_long_strip_splits_into_short_triangles_with_its_area_and_winding() {
        let t = [[Vec3::ZERO, Vec3::new(10.0, 0.0, 0.0), Vec3::new(10.0, 0.0, 0.5)]];
        let out = split_long(&t, 2.0).unwrap();
        let tris: Vec<[Vec3; 3]> = out.chunks_exact(3).map(|c| [Vec3::from(c[0]), Vec3::from(c[1]), Vec3::from(c[2])]).collect();
        let area = |[a, b, c]: &[Vec3; 3]| (*b - *a).cross(*c - *a);
        let whole = area(&t[0]);
        let sum: Vec3 = tris.iter().map(area).sum();
        assert!((sum - whole).length() < 1e-4, "{sum} against {whole}");
        assert!(tris.iter().all(|t| area(t).dot(whole) > 0.0));
        assert!(tris.iter().all(|[a, b, c]| a.distance(*b).max(b.distance(*c)).max(c.distance(*a)) <= 2.0));
        assert!(split_long(&[[Vec3::ZERO, Vec3::X, Vec3::Y]], 2.0).is_none());
    }
}

/// Big set pieces merged by cell (RAEA_RT_CELLS=0 leaves them whole). A mesh baked in world space and merged by
/// material spans the set: MALL RAT's mall-wide and store-wide pieces, each 60-96 m across, so a point in the mall sat
/// inside 170-260 instance boxes and every ray entered that many BLASes (11-24: a shadow ray there cost five times one
/// in the store, and the store's own 14 overlapping pieces 300 times one in the unit scene). Every instance whose world
/// box is over BIG metres has its triangles put in world space, split to SPLIT metres (`split_long`), and binned by
/// centroid into CELL-metre cells, one BLAS per cell and ray mask with one geometry per piece; a hit's record is its
/// cell's first record plus the geometry it hit (gi.wesl `first_hit`). Those instances leave `Instances`; small ones,
/// and anything that moves, stay as they were. Built again only when a big piece comes, goes, moves or changes.
#[derive(Resource, Default, Clone, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
pub struct Cells {
    pub version: u64,
    pub cells: Arc<Vec<Cell>>,
}
#[derive(Clone)]
pub struct Cell {
    pub mask: u8,
    /// world positions, a triangle list
    pub verts: Arc<Vec<[f32; 3]>>,
    /// each piece: its first vertex, its vertex count and its record
    pub geoms: Vec<(u32, u32, records::Record)>,
}
/// the cells' BLASes, in Cells' order, and the version they were built from
#[derive(Resource, Default)]
struct CellBlases(u64, Vec<Blas>);

const BIG: f32 = 12.0;
const CELL: f32 = 8.0;

#[derive(Default)]
struct CellsHeld {
    key: Vec<(AssetId<Mesh>, [u32; 16], u8, [u32; 8])>,
    bounds: HashMap<AssetId<Mesh>, Option<(Vec3, Vec3)>>,
}

fn cells(mut instances: ResMut<Instances>, meshes: Res<Assets<Mesh>>, mut held: Local<CellsHeld>, mut out: ResMut<Cells>) {
    if std::env::var("RAEA_RT_CELLS").as_deref() == Ok("0") {
        return;
    }
    // which instances are big: their mesh's box, put in the world
    let mut big = vec![false; instances.0.len()];
    for (k, (id, m, ..)) in instances.0.iter().enumerate() {
        let b = *held.bounds.entry(*id).or_insert_with(|| {
            let Some(bevy::mesh::VertexAttributeValues::Float32x3(p)) = meshes.get(*id)?.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
            let lo = p.iter().fold(Vec3::splat(f32::MAX), |a, v| a.min(Vec3::from(*v)));
            let hi = p.iter().fold(Vec3::splat(f32::MIN), |a, v| a.max(Vec3::from(*v)));
            (!p.is_empty()).then_some((lo, hi))
        });
        let Some((lo, hi)) = b else { continue };
        let (mut wl, mut wh) = (Vec3::splat(f32::MAX), Vec3::splat(f32::MIN));
        for c in 0..8 {
            let p = m.transform_point3(Vec3::new(if c & 1 == 0 { lo.x } else { hi.x }, if c & 2 == 0 { lo.y } else { hi.y }, if c & 4 == 0 { lo.z } else { hi.z }));
            wl = wl.min(p);
            wh = wh.max(p);
        }
        big[k] = (wh - wl).length() > BIG;
    }
    let key: Vec<_> = instances.0.iter().zip(&big).filter(|(_, b)| **b).map(|((id, m, mask, r), _)| (*id, m.to_cols_array().map(f32::to_bits), *mask, r.map(f32::to_bits))).collect();
    if key != held.key {
        let t0 = std::time::Instant::now();
        // (cell, mask) -> each piece's world triangles in it, with its record
        let mut bins: HashMap<(IVec3, u8), Vec<(usize, Vec<[f32; 3]>, records::Record)>> = HashMap::default();
        for (k, ((id, m, mask, r), _)) in instances.0.iter().zip(&big).enumerate().filter(|(_, (_, b))| **b) {
            let Some(tris) = meshes.get(*id).and_then(emitters::triangles) else { continue };
            let world: Vec<[Vec3; 3]> = tris.iter().map(|t| t.map(|v| m.transform_point3(v))).collect();
            let pieces = split_long(&world, 2.0).unwrap_or_else(|| world.iter().flat_map(|t| t.map(|v| v.to_array())).collect());
            for t in pieces.chunks_exact(3) {
                let c = (Vec3::from(t[0]) + Vec3::from(t[1]) + Vec3::from(t[2])) / 3.0;
                let cell = (c / CELL).floor().as_ivec3();
                let list = bins.entry((cell, *mask)).or_default();
                if list.last().is_none_or(|(kk, ..)| *kk != k) {
                    list.push((k, Vec::new(), *r));
                }
                list.last_mut().unwrap().1.extend_from_slice(t);
            }
        }
        let mut cells: Vec<Cell> = bins
            .into_iter()
            .map(|((_, mask), pieces)| {
                let mut verts = Vec::new();
                let mut geoms = Vec::new();
                for (_, v, r) in pieces {
                    geoms.push((verts.len() as u32, v.len() as u32, r));
                    verts.extend(v);
                }
                Cell { mask, verts: Arc::new(verts), geoms }
            })
            .collect();
        cells.sort_by_key(|c| (c.mask, c.verts.len()));
        if std::env::var_os("RAEA_RT_DEBUG").is_some() {
            let tris: usize = cells.iter().map(|c| c.verts.len() / 3).sum();
            eprintln!("raea rt: {} big pieces merged into {} cells of {CELL} m ({tris} triangles) in {:.0} ms", key.len(), cells.len(), t0.elapsed().as_secs_f32() * 1e3);
        }
        out.version += 1;
        out.cells = Arc::new(cells);
        held.key = key;
    }
    // the big ones are traced as cells, not themselves
    let mut k = 0;
    instances.0.retain(|_| {
        k += 1;
        !big[k - 1]
    });
}
