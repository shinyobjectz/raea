//! raea's own ray scene (renderer R4), so raea GI traces with no hardware ray queries: where the device has none, or
//! under RAEA_RT=soft. Two levels, as the hardware's: each mesh's own LBVH in its own space, built on the GPU once a
//! mesh (bvh.wesl), and an upper tree over the instances' world boxes, built here when an instance comes, goes or
//! moves (`top`), as the TLAS is (lib.rs build_tlas). A still scene costs a comparison a frame. trace.wesl reads both:
//! gi.wesl's binding 1 (`Bvh::top`, where the TLAS is otherwise) and binding 10 (`Bvh::meshes`).

use std::num::NonZeroU64;

use bevy::{
    asset::AssetId,
    mesh::Mesh,
    platform::collections::HashMap,
    prelude::*,
    render::{
        mesh::{allocator::MeshAllocator, RenderMesh},
        render_asset::{ExtractedAssets, RenderAssets},
        render_resource::{
            binding_types::{self, storage_buffer_read_only_sized, storage_buffer_sized, uniform_buffer_sized},
            *,
        },
        renderer::{RenderDevice, RenderQueue},
    },
};

use crate::{records, Instances};

/// Whether raea traces its own scene: the device has no ray queries, or RAEA_RT=soft asks for it.
pub fn soft(device: &RenderDevice) -> bool {
    crate::gi::switch("RAEA_RT", "soft") || !device.features().contains(WgpuFeatures::EXPERIMENTAL_RAY_QUERY)
}

/// RAEA_RT_SOFT_CHECK=1, where the device has ray queries: raea's own scene is built beside the TLAS (which the passes
/// still trace), and each build is checked against it, ray for ray (check.wesl)
fn checking(device: &RenderDevice) -> bool {
    !soft(device) && crate::gi::switch("RAEA_RT_SOFT_CHECK", "1")
}

/// The shader defs of a pass that traces with gi.wesl: SOFT_RT where raea traces its own scene
pub fn defs(device: &RenderDevice) -> Vec<bevy::shader::ShaderDefVal> {
    if soft(device) { vec!["SOFT_RT".into()] } else { Vec::new() }
}

/// raea's own scene, as trace.wesl reads it: the upper tree with its instances, and every mesh's own tree
#[derive(Resource)]
pub struct Bvh {
    pub top: Buffer,
    pub meshes: Buffer,
    /// where each mesh's tree is in `meshes`, for another upper tree over the same meshes (the scene binder's, PT2)
    pub(crate) placed: HashMap<AssetId<Mesh>, Placed>,
}

/// bvh.wesl's passes, in the order a mesh's build runs them
const ENTRIES: [&str; 9] = ["reset", "flatten", "morton", "count", "scan", "scatter", "karras", "fit", "pack"];
/// a Build's slot in the uniform buffer (dynamic offsets align to 256), and its size
const SLOT: u64 = 256;
const BUILD: u64 = 96;
/// the sort's block (bvh.wesl BLOCK)
const BLOCK: u32 = 1024;
/// trace.wesl's LEAF: a child that is a triangle or an instance
const LEAF: u32 = 0x8000_0000;

#[derive(Resource)]
pub(crate) struct Pipelines {
    layout: BindGroupLayoutDescriptor,
    ids: [CachedComputePipelineId; 9],
    /// check.wesl's, under RAEA_RT_SOFT_CHECK
    check: Option<(BindGroupLayoutDescriptor, CachedComputePipelineId)>,
}

fn layout() -> BindGroupLayoutDescriptor {
    let rw = || storage_buffer_sized(false, None);
    BindGroupLayoutDescriptor::new(
        "raea_rt_bvh_layout",
        &BindGroupLayoutEntries::sequential(
            ShaderStages::COMPUTE,
            (uniform_buffer_sized(true, NonZeroU64::new(BUILD)), storage_buffer_read_only_sized(false, None), storage_buffer_read_only_sized(false, None), rw(), rw(), rw(), rw(), rw(), rw(), rw(), rw()),
        ),
    )
}

pub(crate) fn init(mut commands: Commands, assets: Res<AssetServer>, cache: Res<PipelineCache>, device: Res<RenderDevice>) {
    if !soft(&device) && !checking(&device) {
        return;
    }
    let layout = layout();
    let shader = assets.load("embedded://raea_sys_rt/bvh.wesl");
    let ids = ENTRIES.map(|entry| crate::cache::pipeline(&cache, "raea_rt_bvh", std::slice::from_ref(&layout), &shader, entry, Vec::new()));
    let check = checking(&device).then(|| {
        let ro = || storage_buffer_read_only_sized(false, None);
        let layout = BindGroupLayoutDescriptor::new(
            "raea_rt_check_layout",
            &BindGroupLayoutEntries::with_indices(ShaderStages::COMPUTE, ((0, storage_buffer_sized(false, None)), (1, ro()), (2, binding_types::acceleration_structure()), (10, ro()))),
        );
        let id = crate::cache::pipeline(&cache, "raea_rt_check", std::slice::from_ref(&layout), &assets.load("embedded://raea_sys_rt/check.wesl"), "main", Vec::new());
        (layout, id)
    });
    commands.insert_resource(Pipelines { layout, ids, check });
}

/// Where a mesh's tree starts in `Bvh::meshes` (vec4s), its triangles, and its box in its own space
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Placed {
    start: u32,
    tris: u32,
    lo: Vec3,
    hi: Vec3,
}

/// What the last builds were of: each instance's mesh, transform and mask (the upper tree), and each mesh's tree and
/// the mesh changes seen when the meshes were built
#[derive(Default)]
pub(crate) struct Held {
    key: Vec<(AssetId<Mesh>, [f32; 12], u8)>,
    placed: HashMap<AssetId<Mesh>, Placed>,
    meshes: Option<Buffer>,
    changes: u64,
    meshes_at: Option<u64>,
    top: Option<Buffer>,
    records: Vec<records::Record>,
    record_buf: Option<Buffer>,
    no_indices: Option<Buffer>,
}

/// bvh.wesl's Build, in its uniform slot: the mesh's triangles, where pack writes it, its first vertex and a vertex's
/// floats, its indices (kind, first), the sort pass's shift, the sort's blocks, the fit pass
#[allow(clippy::too_many_arguments)]
fn slot(n: u32, first: u32, vertex: (u32, u32), index: (u32, u32), shift: u32, blocks: u32, level: u32) -> Vec<u8> {
    let words = [n, first, n, 0, 0, vertex.0, vertex.1, index.0, index.1, shift, blocks, level];
    let rows = [1.0f32, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0];
    let mut b: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).chain(rows.iter().flat_map(|f| f.to_le_bytes())).collect();
    b.resize(SLOT as usize, 0);
    b
}

/// dispatches enough workgroups of `size` for `threads`, past 65535 along y (bvh.wesl reads id.x + id.y * 65535 * 64)
fn dispatch(pass: &mut wgpu::ComputePass, threads: u32, size: u32) {
    let groups = threads.div_ceil(size).max(1);
    pass.dispatch_workgroups(groups.min(65535), groups.div_ceil(65535), 1);
}

/// fit dispatches for a mesh of n triangles: one a level, as deep as an LBVH over 30-bit codes and their places can go
fn fits(n: u32) -> u32 {
    (31 + 32 - n.leading_zeros()).min(64)
}

/// A mesh the scene traces, read from the mesh allocator's slabs: its vertex slab, first vertex and a vertex's floats,
/// its index slab with its first index and kind (1 u16, 2 u32), and its triangles
struct Source<'a> {
    vertices: &'a Buffer,
    first_vertex: u32,
    stride: u32,
    indices: Option<(&'a Buffer, u32, u32)>,
    tris: u32,
}

fn source<'a>(id: AssetId<Mesh>, meshes: &'a RenderAssets<RenderMesh>, alloc: &'a MeshAllocator) -> Option<Source<'a>> {
    let (v, ix, stride) = crate::traced_mesh(id, meshes, alloc)?;
    let tris = ix.as_ref().map_or(v.range.len(), |(ix, _)| ix.range.len()) as u32 / 3;
    (stride % 4 == 0 && tris > 0).then(|| Source { vertices: v.buffer, first_vertex: v.range.start, stride: (stride / 4) as u32, indices: ix.map(|(ix, f)| (ix.buffer, ix.range.start, if f == IndexFormat::Uint16 { 1 } else { 2 })), tris })
}

/// The vec4s a mesh of n triangles takes in the meshes buffer (bvh.wesl's pack): a wide node for each of its n - 1
/// binary nodes (7 vec4s: its up to four grandchildren's boxes by axis, then their links), then 3 a triangle (R8)
fn bvh_words(n: u32) -> u32 {
    7 * (n - 1) + 3 * n
}

/// Every mesh's tree into one buffer, each built on the GPU in turn through the same scratch buffers.
fn build_meshes(sources: &[(AssetId<Mesh>, Source)], bounds: &HashMap<AssetId<Mesh>, (Vec3, Vec3)>, passes: &[&ComputePipeline], layout: &BindGroupLayout, held: &mut Held, device: &RenderDevice, queue: &RenderQueue) -> Buffer {
    let buffer = |label: &str, size: u64, usage: BufferUsages| device.create_buffer(&BufferDescriptor { label: Some(label), size: size.max(16), usage, mapped_at_creation: false });
    let s = BufferUsages::STORAGE | BufferUsages::COPY_DST;
    let most = sources.iter().map(|(_, m)| m.tris).max().unwrap_or(1) as u64;
    let mut placed = HashMap::default();
    let mut at = 0u32;
    for (id, m) in sources {
        let (lo, hi) = bounds.get(id).copied().unwrap_or((Vec3::ZERO, Vec3::ZERO));
        placed.insert(*id, Placed { start: at, tris: m.tris, lo, hi });
        at += bvh_words(m.tris);
    }
    let out = buffer("raea rt meshes", 16 * at as u64, s);
    let tris = buffer("raea rt bvh triangles", 48 * most, s);
    let scratch_bounds = buffer("raea rt bvh bounds", 24, s);
    let keys = buffer("raea rt bvh keys", 8 * most, s);
    let vals = buffer("raea rt bvh values", 8 * most, s);
    let hist = buffer("raea rt bvh counts", 64 * most.div_ceil(BLOCK as u64), s);
    let links = buffer("raea rt bvh links", 12 * most, s);
    let boxes = buffer("raea rt bvh boxes", 32 * most, s);
    let no_indices = held.no_indices.get_or_insert_with(|| buffer("raea rt bvh no indices", 16, BufferUsages::STORAGE)).clone();
    // each mesh's slots: reset and flatten, morton, the eight sort passes, karras, its fits, pack
    let mut slots = Vec::new();
    let mut firsts = Vec::new();
    for (id, m) in sources {
        firsts.push(slots.len() as u64 / SLOT);
        let (n, start, blocks) = (m.tris, placed[id].start, m.tris.div_ceil(BLOCK));
        let index = m.indices.map_or((0, 0), |(_, first, kind)| (kind, first));
        let general = |shift: u32, level: u32| slot(n, start, (m.first_vertex, m.stride), index, shift, blocks, level);
        slots.extend(general(0, 0));
        for pass in 0..8 {
            slots.extend(general(4 * pass, 0));
        }
        for level in 1..=fits(n) {
            slots.extend(general(0, level));
        }
    }
    let uniforms = buffer("raea rt bvh builds", slots.len() as u64, BufferUsages::UNIFORM | BufferUsages::COPY_DST);
    queue.write_buffer(&uniforms, 0, &slots);
    let group = |vertices: &Buffer, indices: &Buffer| {
        device.create_bind_group(
            "raea_rt_bvh",
            layout,
            &BindGroupEntries::sequential((
                BufferBinding { buffer: &uniforms, offset: 0, size: NonZeroU64::new(BUILD) },
                BufferBinding { buffer: vertices, offset: 0, size: NonZeroU64::new(vertices.size() & !3) },
                BufferBinding { buffer: indices, offset: 0, size: NonZeroU64::new(indices.size() & !3) },
                tris.as_entire_binding(),
                scratch_bounds.as_entire_binding(),
                keys.as_entire_binding(),
                vals.as_entire_binding(),
                hist.as_entire_binding(),
                links.as_entire_binding(),
                boxes.as_entire_binding(),
                out.as_entire_binding(),
            )),
        )
    };
    let mut groups: Vec<((BufferId, BufferId), BindGroup)> = Vec::new();
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt meshes") });
    {
        let mut pass = enc.begin_compute_pass(&ComputePassDescriptor { label: Some("raea rt meshes"), timestamp_writes: None });
        for ((_, m), first) in sources.iter().zip(firsts) {
            let ix = m.indices.map_or(&no_indices, |(b, ..)| b);
            let pair = (m.vertices.id(), ix.id());
            let at = groups.iter().position(|(k, _)| *k == pair).unwrap_or_else(|| {
                groups.push((pair, group(m.vertices, ix)));
                groups.len() - 1
            });
            let g = &groups[at].1;
            let (n, blocks) = (m.tris, m.tris.div_ceil(BLOCK));
            let run = |pass: &mut wgpu::ComputePass, pipe: usize, slot: u64, threads: u32, size: u32| {
                pass.set_pipeline(passes[pipe]);
                pass.set_bind_group(0, g, &[(slot * SLOT) as u32]);
                dispatch(pass, threads, size);
            };
            run(&mut pass, 0, first, 1, 1);
            run(&mut pass, 1, first, n, 64);
            run(&mut pass, 2, first, n, 64);
            let mut slot = first;
            for _ in 0..8 {
                slot += 1;
                run(&mut pass, 3, slot, blocks * 256, 256);
                run(&mut pass, 4, slot, 256, 256);
                run(&mut pass, 5, slot, blocks * 256, 256);
            }
            run(&mut pass, 6, slot, n - 1, 64);
            for _ in 0..fits(n) {
                slot += 1;
                run(&mut pass, 7, slot, n - 1, 64);
            }
            run(&mut pass, 8, slot, n, 64);
        }
    }
    queue.submit([enc.finish()]);
    held.placed = placed;
    out
}

/// An upper tree over instances of placed meshes (each its mesh's tree, its world-from-mesh transform, its record and
/// its mask) as trace.wesl's `top` reads it: a header (where the instances start, how many), the tree over their world
/// boxes, then each instance (its world-to-mesh transform by rows, its mesh's start and triangles, record and mask),
/// written into `old` if it fits, else a new buffer.
pub(crate) fn write_top(items: &[(Placed, Mat4, u32, u32)], old: Option<Buffer>, label: &'static str, device: &RenderDevice, queue: &RenderQueue) -> Buffer {
    let boxes: Vec<_> = items.iter().map(|(p, m, ..)| world_box(m, p.lo, p.hi)).collect();
    let nodes = upper(&boxes);
    let base = 1 + 4 * nodes.len() as u32;
    let mut words: Vec<f32> = vec![f32::from_bits(base), f32::from_bits(items.len() as u32), 0.0, 0.0];
    words.extend(nodes.iter().flatten());
    for (p, m, rec, mask) in items {
        let inv = m.inverse().transpose().to_cols_array();
        words.extend(&inv[..12]);
        words.extend([f32::from_bits(p.start), f32::from_bits(p.tris), f32::from_bits(*rec), f32::from_bits(*mask)]);
        words.extend([0.0; 4]);
    }
    let bytes: Vec<u8> = words.iter().flat_map(|f| f.to_le_bytes()).collect();
    let top = match old {
        Some(t) if t.size() >= bytes.len() as u64 => t,
        _ => device.create_buffer(&BufferDescriptor { label: Some(label), size: (bytes.len() as u64 * 3 / 2).max(64), usage: BufferUsages::STORAGE | BufferUsages::COPY_DST, mapped_at_creation: false }),
    };
    queue.write_buffer(&top, 0, &bytes);
    top
}

/// The upper tree over boxes (lo, hi): its internal nodes, each its two children with their boxes as trace.wesl's
/// `visit` reads them (16 floats: left lo and the left child, left hi and the right child, right lo, right hi), a
/// child that is a box being LEAF and its place. Split at the median of the longest side of its boxes' centres. Node 0
/// is the root; one box has no node.
fn upper(boxes: &[(Vec3, Vec3)]) -> Vec<[f32; 16]> {
    fn build(ix: &mut [u32], boxes: &[(Vec3, Vec3)], nodes: &mut Vec<[f32; 16]>) -> (u32, Vec3, Vec3) {
        if let [i] = ix {
            let (lo, hi) = boxes[*i as usize];
            return (LEAF | *i, lo, hi);
        }
        let me = nodes.len();
        nodes.push([0.0; 16]);
        let centre = |i: &u32| boxes[*i as usize].0 + boxes[*i as usize].1;
        let (lo, hi) = ix.iter().fold((Vec3::MAX, Vec3::MIN), |(lo, hi), i| (lo.min(centre(i)), hi.max(centre(i))));
        let side = hi - lo;
        let axis = if side.x >= side.y && side.x >= side.z { 0 } else if side.y >= side.z { 1 } else { 2 };
        let mid = ix.len() / 2;
        ix.select_nth_unstable_by(mid, |a, b| centre(a)[axis].total_cmp(&centre(b)[axis]));
        let (left, right) = ix.split_at_mut(mid);
        let (l, llo, lhi) = build(left, boxes, nodes);
        let (r, rlo, rhi) = build(right, boxes, nodes);
        let f = f32::from_bits;
        nodes[me] = [llo.x, llo.y, llo.z, f(l), lhi.x, lhi.y, lhi.z, f(r), rlo.x, rlo.y, rlo.z, 0.0, rhi.x, rhi.y, rhi.z, 0.0];
        (me as u32, llo.min(rlo), lhi.max(rhi))
    }
    let mut nodes = Vec::new();
    let mut ix: Vec<u32> = (0..boxes.len() as u32).collect();
    if !ix.is_empty() {
        build(&mut ix, boxes, &mut nodes);
    }
    nodes
}

/// A box in its own space (lo, hi) through a transform: the box around it in the world
fn world_box(m: &Mat4, lo: Vec3, hi: Vec3) -> (Vec3, Vec3) {
    let (c, h) = (m.transform_point3((lo + hi) * 0.5), (hi - lo) * 0.5);
    let half = Mat3::from_cols(m.x_axis.truncate().abs(), m.y_axis.truncate().abs(), m.z_axis.truncate().abs()) * h;
    (c - half, c + half)
}

/// raea's own scene again where it changed: a mesh's tree when the meshes traced change (a new one, one changed or
/// gone), the upper tree when an instance comes, goes or moves. Every visible opaque instance of a triangle-list
/// mesh with its positions first, as the BLASes take them.
#[allow(clippy::too_many_arguments)]
pub(crate) fn build(
    mut commands: Commands,
    instances: Option<Res<Instances>>,
    extracted: Res<ExtractedAssets<RenderMesh>>,
    meshes: Res<RenderAssets<RenderMesh>>,
    alloc: Res<MeshAllocator>,
    pipelines: Option<Res<Pipelines>>,
    cache: Res<PipelineCache>,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
    mut held: Local<Held>,
) {
    let (Some(instances), Some(p)) = (instances, pipelines) else { return };
    let t0 = std::time::Instant::now();
    let held = &mut *held;
    if !extracted.removed.is_empty() || !extracted.modified.is_empty() {
        held.changes += 1;
        if std::env::var_os("RAEA_RT_TRACE").is_some() {
            eprintln!("raea rt trace: (bvh) meshes changed: {} removed, {} modified, {} added", extracted.removed.len(), extracted.modified.len(), extracted.added.len());
        }
    }
    let Some(passes) = p.ids.iter().map(|id| cache.get_compute_pipeline(*id)).collect::<Option<Vec<_>>>() else {
        crate::debug_once("bvh build waits on its pipelines");
        return;
    };
    // the meshes this frame's instances want, each with its box (the instance's Aabb, or the box its mesh's tree was
    // built with); an instance with neither waits
    let mut wanted: Vec<AssetId<Mesh>> = Vec::new();
    let mut bounds = HashMap::default();
    let mut traced = Vec::new();
    for ((id, m, mask, rec), b) in instances.0.iter().zip(&instances.1) {
        let Some(b) = b.or_else(|| held.placed.get(id).map(|p| (p.lo, p.hi))) else { continue };
        if bounds.insert(*id, b).is_none() {
            wanted.push(*id);
        }
        traced.push((*id, *m, *mask, *rec));
    }
    // the mesh trees again when a mesh changed or a wanted one has none. A mesh missing from a frame's instances keeps
    // its tree (a rebuild only drops it when something else needs one), and a rebuild waits while a mesh with a tree
    // can't be read (its data moving): built without it, every instance of it would leave the scene for those frames
    // (renderer PT2: the room's shot lost 6030 of 9189 slots on one)
    let mut rebuilt = false;
    if held.meshes_at != Some(held.changes) || wanted.iter().any(|id| !held.placed.contains_key(id)) {
        let mut sources: Vec<(AssetId<Mesh>, Source)> = Vec::new();
        let mut waits = false;
        for id in &wanted {
            match source(*id, &meshes, &alloc) {
                Some(s) => sources.push((*id, s)),
                None => waits |= held.placed.contains_key(id) && !extracted.removed.contains(id),
            }
        }
        if waits {
            crate::debug_once("bvh meshes wait: a mesh with a tree can't be read this frame");
        } else {
            sources.sort_by_key(|(id, _)| *id);
            let built = build_meshes(&sources, &bounds, &passes, &cache.get_bind_group_layout(&p.layout), held, &device, &queue);
            held.meshes = Some(built);
            held.meshes_at = Some(held.changes);
            rebuilt = true;
            if std::env::var_os("RAEA_RT_TRACE").is_some() {
                eprintln!("raea rt trace: mesh trees built: {} meshes", sources.len());
            }
            crate::debug_once(&format!("bvh meshes built: {} meshes, {} triangles", sources.len(), sources.iter().map(|(_, s)| s.tris).sum::<u32>()));
        }
    }
    traced.retain(|(id, ..)| held.placed.contains_key(id));
    if soft(&device) {
        records::keep(&mut commands, &mut held.records, &mut held.record_buf, traced.iter().map(|t| t.3).collect(), &device, &queue);
    }
    let key: Vec<_> = traced.iter().map(crate::held_key).collect();
    let Some(meshes_buf) = held.meshes.clone() else { return };
    if !rebuilt && key == held.key && held.top.is_some() {
        return;
    }
    // the upper tree, its record each instance's place
    let items: Vec<_> = traced.iter().enumerate().map(|(k, (id, m, mask, _))| (held.placed[id], *m, k as u32, *mask as u32)).collect();
    let top = write_top(&items, held.top.take(), "raea rt top", &device, &queue);
    commands.insert_resource(Bvh { top: top.clone(), meshes: meshes_buf, placed: held.placed.clone() });
    held.top = Some(top);
    held.key = key;
    crate::spent(1, t0);
    crate::TLAS_BUILT[0].fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    crate::TLAS_BUILT[1].store(traced.len() as u64, std::sync::atomic::Ordering::Relaxed);
    crate::debug_once(&format!("bvh upper tree built: {} instances", traced.len()));
}

/// RAEA_RT_SOFT_CHECK: a million rays through the TLAS and raea's own scene each time the scene is built, and how they
/// agree, said on stderr. Waits for the GPU: a check, not a render.
pub(crate) fn check(bvh: Option<Res<Bvh>>, scene: Option<Res<crate::Scene>>, p: Option<Res<Pipelines>>, cache: Res<PipelineCache>, device: Res<RenderDevice>, queue: Res<RenderQueue>, mut done: Local<Option<(BufferId, BufferId)>>) {
    let (Some(bvh), Some(scene), Some(p)) = (bvh, scene, p) else { return };
    let Some((layout, id)) = &p.check else { return };
    let now = (bvh.top.id(), bvh.meshes.id());
    if *done == Some(now) {
        return;
    }
    let Some(pipeline) = cache.get_compute_pipeline(*id) else { return };
    *done = Some(now);
    let tally = device.create_buffer(&BufferDescriptor { label: Some("raea rt check"), size: 32, usage: BufferUsages::STORAGE | BufferUsages::COPY_SRC | BufferUsages::COPY_DST, mapped_at_creation: false });
    let read = device.create_buffer(&BufferDescriptor { label: Some("raea rt check read"), size: 32, usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST, mapped_at_creation: false });
    let group = device.create_bind_group("raea_rt_check", &cache.get_bind_group_layout(layout), &BindGroupEntries::with_indices(((0, tally.as_entire_binding()), (1, bvh.top.as_entire_binding()), (2, scene.0.as_binding()), (10, bvh.meshes.as_entire_binding()))));
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt check") });
    enc.clear_buffer(&tally, 0, None);
    {
        let mut pass = enc.begin_compute_pass(&ComputePassDescriptor { label: Some("raea rt check"), timestamp_writes: None });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &group, &[]);
        pass.dispatch_workgroups(16384, 1, 1);
    }
    enc.copy_buffer_to_buffer(&tally, 0, &read, 0, 32);
    queue.submit([enc.finish()]);
    read.slice(..).map_async(MapMode::Read, |_| ());
    if let Err(e) = device.wgpu_device().poll(wgpu::PollType::wait_indefinitely()) {
        eprintln!("raea rt check: waiting for the GPU failed: {e}");
        return;
    }
    let t: Vec<u32> = match read.slice(..).get_mapped_range() {
        Ok(view) => view.chunks(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect(),
        Err(e) => return eprintln!("raea rt check: reading its tally failed: {e}"),
    };
    eprintln!("raea rt check: {} rays: {} both miss, {} agree, {} at another distance, {} on another record, {} only the hardware hit, {} only raea's own", t[0], t[1], t[2], t[3], t[4], t[5], t[6]);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// every box under the root once, each node's boxes holding the boxes under them
    #[test]
    fn the_upper_tree_holds_every_box_once() {
        let boxes: Vec<(Vec3, Vec3)> = (0..37).map(|i| { let c = Vec3::new((i * 7 % 11) as f32, (i % 5) as f32, (i * 3 % 13) as f32); (c - 0.5, c + 0.5) }).collect();
        let nodes = upper(&boxes);
        assert_eq!(nodes.len(), boxes.len() - 1);
        fn walk(c: u32, nodes: &[[f32; 16]], boxes: &[(Vec3, Vec3)], seen: &mut Vec<u32>) -> (Vec3, Vec3) {
            if c & LEAF != 0 {
                seen.push(c & !LEAF);
                return boxes[(c & !LEAF) as usize];
            }
            let n = nodes[c as usize];
            for (k, child) in [(0, n[3].to_bits()), (8, n[7].to_bits())] {
                let (lo, hi) = walk(child, nodes, boxes, seen);
                let (blo, bhi) = (Vec3::new(n[k], n[k + 1], n[k + 2]), Vec3::new(n[k + 4], n[k + 5], n[k + 6]));
                assert!(blo.cmple(lo).all() && bhi.cmpge(hi).all());
            }
            let (l, r) = (Vec3::new(n[0], n[1], n[2]).min(Vec3::new(n[8], n[9], n[10])), Vec3::new(n[4], n[5], n[6]).max(Vec3::new(n[12], n[13], n[14])));
            (l, r)
        }
        let mut seen = Vec::new();
        walk(0, &nodes, &boxes, &mut seen);
        seen.sort();
        assert_eq!(seen, (0..37).collect::<Vec<_>>());
    }

    /// a turned and moved box's world box holds all eight of its corners
    #[test]
    fn a_world_box_holds_the_turned_box() {
        let m = Mat4::from_scale_rotation_translation(Vec3::new(2.0, 1.0, 0.5), Quat::from_rotation_y(0.7) * Quat::from_rotation_x(0.3), Vec3::new(3.0, -1.0, 4.0));
        let (lo, hi) = (Vec3::new(-1.0, 0.0, -2.0), Vec3::new(1.0, 3.0, 2.0));
        let (wlo, whi) = world_box(&m, lo, hi);
        for i in 0..8 {
            let c = Vec3::new(if i & 1 == 0 { lo.x } else { hi.x }, if i & 2 == 0 { lo.y } else { hi.y }, if i & 4 == 0 { lo.z } else { hi.z });
            let w = m.transform_point3(c);
            assert!(wlo.cmple(w + 1e-4).all() && whi.cmpge(w - 1e-4).all(), "{w} outside {wlo} {whi}");
        }
    }
}
