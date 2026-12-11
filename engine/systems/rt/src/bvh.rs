//! raea's own ray scene (renderer R4): every traced triangle in world space under one LBVH, built on the GPU
//! (bvh.wesl), so raea GI traces with no hardware ray queries: where the device has none, or under RAEA_RT=soft.
//! Built when the instances change, as the TLAS is (lib.rs build_tlas): a still scene costs a comparison a frame.
//! gi.wesl's soft_trace reads it at its binding 1 (`Bvh`), where the TLAS is otherwise.

use std::num::NonZeroU64;

use bevy::{
    asset::AssetId,
    mesh::{Mesh, PrimitiveTopology},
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

/// The packed LBVH (bvh.wesl's `out`): gi.wesl's binding 1 when `soft`.
#[derive(Resource)]
pub struct Bvh(pub Buffer);

/// bvh.wesl's passes, in the order a build runs them
const ENTRIES: [&str; 8] = ["flatten", "morton", "count", "scan", "scatter", "karras", "fit", "pack"];
/// a Build's slot in the uniform buffer (dynamic offsets align to 256), and its size
const SLOT: u64 = 256;
const BUILD: u64 = 96;
/// fit dispatches: one a level, more than an LBVH over 30-bit codes and their places can be deep
const FITS: u32 = 64;
/// the sort's block (bvh.wesl BLOCK)
const BLOCK: u32 = 1024;

#[derive(Resource)]
pub(crate) struct Pipelines {
    layout: BindGroupLayoutDescriptor,
    ids: [CachedComputePipelineId; 8],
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
        let layout = BindGroupLayoutDescriptor::new(
            "raea_rt_check_layout",
            &BindGroupLayoutEntries::sequential(ShaderStages::COMPUTE, (storage_buffer_sized(false, None), storage_buffer_read_only_sized(false, None), binding_types::acceleration_structure())),
        );
        let id = crate::cache::pipeline(&cache, "raea_rt_check", std::slice::from_ref(&layout), &assets.load("embedded://raea_sys_rt/check.wesl"), "main", Vec::new());
        (layout, id)
    });
    commands.insert_resource(Pipelines { layout, ids, check });
}

/// What the last build was of: each instance's mesh, transform and mask, and the mesh changes seen by then
#[derive(Default)]
pub(crate) struct Held {
    key: Vec<(AssetId<Mesh>, [f32; 12], u8)>,
    changes: u64,
    built_at: Option<u64>,
    records: Vec<records::Record>,
    record_buf: Option<Buffer>,
    no_indices: Option<Buffer>,
}

/// bvh.wesl's Build, in its uniform slot
#[allow(clippy::too_many_arguments)]
fn slot(n: u32, first: u32, count: u32, rec: u32, mask: u32, vertex: (u32, u32), index: (u32, u32), shift: u32, blocks: u32, level: u32, rows: [f32; 12]) -> Vec<u8> {
    let words = [n, first, count, rec, mask, vertex.0, vertex.1, index.0, index.1, shift, blocks, level];
    let mut b: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).chain(rows.iter().flat_map(|f| f.to_le_bytes())).collect();
    b.resize(SLOT as usize, 0);
    b
}

/// dispatches enough workgroups of `size` for `threads`, past 65535 along y (bvh.wesl reads id.x + id.y * 65535 * 64)
fn dispatch(pass: &mut wgpu::ComputePass, threads: u32, size: u32) {
    let groups = threads.div_ceil(size).max(1);
    pass.dispatch_workgroups(groups.min(65535), groups.div_ceil(65535), 1);
}

/// The LBVH again when the instances changed: every visible opaque instance of a triangle-list mesh with its positions
/// first, as the BLASes take them, its triangles read from the mesh allocator's slabs.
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
    if !extracted.removed.is_empty() || !extracted.modified.is_empty() {
        held.changes += 1;
    }
    let Some(passes) = p.ids.iter().map(|id| cache.get_compute_pipeline(*id)).collect::<Option<Vec<_>>>() else {
        crate::debug_once("bvh build waits on its pipelines");
        return;
    };
    // the instances it can trace: their slabs, a vertex's floats, triangles, transform (rows), mask and record
    struct Part<'a> {
        id: AssetId<Mesh>,
        vertices: &'a Buffer,
        first_vertex: u32,
        stride: u32,
        indices: Option<(&'a Buffer, u32, u32)>,
        tris: u32,
        rows: [f32; 12],
        mask: u8,
        rec: records::Record,
    }
    let mut parts = Vec::new();
    for (id, m, mask, rec) in &instances.0 {
        let (Some(mesh), Some(v)) = (meshes.get(*id), alloc.mesh_vertex_slice(id)) else { continue };
        let ix = mesh.index_format().and_then(|f| alloc.mesh_index_slice(id).map(|ix| (ix, f)));
        if mesh.indexed() && ix.is_none() {
            continue;
        }
        let stride = mesh.layout.0.layout().array_stride;
        let traceable = mesh.primitive_topology() == PrimitiveTopology::TriangleList && mesh.layout.0.attribute_ids().first() == Some(&Mesh::ATTRIBUTE_POSITION.id) && stride % 4 == 0;
        let tris = ix.as_ref().map_or(v.range.len(), |(ix, _)| ix.range.len()) as u32 / 3;
        if !traceable || tris == 0 {
            continue;
        }
        let indices = ix.map(|(ix, f)| (ix.buffer, ix.range.start, if f == IndexFormat::Uint16 { 1 } else { 2 }));
        parts.push(Part { id: *id, vertices: v.buffer, first_vertex: v.range.start, stride: (stride / 4) as u32, indices, tris, rows: m.transpose().to_cols_array()[..12].try_into().unwrap(), mask: *mask, rec: *rec });
    }
    let held = &mut *held;
    // (checked beside the TLAS, the TLAS keeps the records)
    if soft(&device) {
        records::keep(&mut commands, &mut held.records, &mut held.record_buf, parts.iter().map(|p| p.rec).collect(), &device, &queue);
    }
    let key: Vec<_> = parts.iter().map(|p| (p.id, p.rows, p.mask)).collect();
    if held.built_at == Some(held.changes) && key == held.key {
        return;
    }
    let n: u32 = parts.iter().map(|p| p.tris).sum();
    let buffer = |label: &str, size: u64, usage: BufferUsages| device.create_buffer(&BufferDescriptor { label: Some(label), size: size.max(16), usage, mapped_at_creation: false });
    let out = buffer("raea rt bvh", 16 * (1 + 4 * n.saturating_sub(1) as u64 + 3 * n as u64), BufferUsages::STORAGE | BufferUsages::COPY_DST);
    if n == 0 {
        queue.write_buffer(&out, 0, &[0u8; 16]);
    } else {
        let s = BufferUsages::STORAGE | BufferUsages::COPY_DST;
        let tris = buffer("raea rt bvh triangles", 48 * n as u64, s);
        let bounds = buffer("raea rt bvh bounds", 24, s);
        let keys = buffer("raea rt bvh keys", 8 * n as u64, s);
        let vals = buffer("raea rt bvh values", 8 * n as u64, s);
        let blocks = n.div_ceil(BLOCK);
        let hist = buffer("raea rt bvh counts", 64 * blocks as u64, s);
        let links = buffer("raea rt bvh links", 12 * (n as u64 - 1), s);
        let boxes = buffer("raea rt bvh boxes", 32 * (n as u64 - 1), s);
        let no_indices = held.no_indices.get_or_insert_with(|| buffer("raea rt bvh no indices", 16, BufferUsages::STORAGE)).clone();
        // the uniform slots: each part's flatten, then morton, the eight sort passes, karras, the fits and pack
        let mut slots = Vec::new();
        let mut first = 0;
        for (k, part) in parts.iter().enumerate() {
            let index = part.indices.map_or((0, 0), |(_, start, kind)| (kind, start));
            slots.extend(slot(n, first, part.tris, k as u32, part.mask as u32, (part.first_vertex, part.stride), (index.0, index.1), 0, blocks, 0, part.rows));
            first += part.tris;
        }
        let general = |shift: u32, level: u32| slot(n, 0, 0, 0, 0, (0, 0), (0, 0), shift, blocks, level, [0.0; 12]);
        slots.extend(general(0, 0));
        for pass in 0..8 {
            slots.extend(general(4 * pass, 0));
        }
        slots.extend(general(0, 0));
        for level in 1..=FITS {
            slots.extend(general(0, level));
        }
        slots.extend(general(0, 0));
        let uniforms = buffer("raea rt bvh builds", slots.len() as u64, BufferUsages::UNIFORM | BufferUsages::COPY_DST);
        queue.write_buffer(&uniforms, 0, &slots);
        let start: Vec<u8> = [u32::MAX; 3].iter().chain(&[0u32; 3]).flat_map(|w| w.to_le_bytes()).collect();
        queue.write_buffer(&bounds, 0, &start);
        // a bind group for each pair of slabs the parts read
        let layout = cache.get_bind_group_layout(&p.layout);
        let group = |vertices: &Buffer, indices: &Buffer| {
            let words = NonZeroU64::new(indices.size() & !3);
            device.create_bind_group(
                "raea_rt_bvh",
                &layout,
                &BindGroupEntries::sequential((
                    BufferBinding { buffer: &uniforms, offset: 0, size: NonZeroU64::new(BUILD) },
                    BufferBinding { buffer: vertices, offset: 0, size: NonZeroU64::new(vertices.size() & !3) },
                    BufferBinding { buffer: indices, offset: 0, size: words },
                    tris.as_entire_binding(),
                    bounds.as_entire_binding(),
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
        let mut part_group = Vec::new();
        for part in &parts {
            let ix = part.indices.map_or(&no_indices, |(b, ..)| b);
            let pair = (part.vertices.id(), ix.id());
            let at = groups.iter().position(|(k, _)| *k == pair).unwrap_or_else(|| {
                groups.push((pair, group(part.vertices, ix)));
                groups.len() - 1
            });
            part_group.push(at);
        }
        let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea rt bvh") });
        // when each node was fitted: none yet
        enc.clear_buffer(&links, 8 * (n as u64 - 1), None);
        {
            let mut pass = enc.begin_compute_pass(&ComputePassDescriptor { label: Some("raea rt bvh"), timestamp_writes: None });
            pass.set_pipeline(passes[0]);
            for (k, part) in parts.iter().enumerate() {
                pass.set_bind_group(0, &groups[part_group[k]].1, &[(k as u64 * SLOT) as u32]);
                dispatch(&mut pass, part.tris, 64);
            }
            let g = &groups[0].1;
            let mut at = parts.len() as u64;
            let run = |pass: &mut wgpu::ComputePass, pipe: usize, slot: u64, threads: u32, size: u32| {
                pass.set_pipeline(passes[pipe]);
                pass.set_bind_group(0, g, &[(slot * SLOT) as u32]);
                dispatch(pass, threads, size);
            };
            run(&mut pass, 1, at, n, 64);
            at += 1;
            for _ in 0..8 {
                run(&mut pass, 2, at, blocks * 256, 256);
                run(&mut pass, 3, at, 256, 256);
                run(&mut pass, 4, at, blocks * 256, 256);
                at += 1;
            }
            run(&mut pass, 5, at, n - 1, 64);
            at += 1;
            for _ in 0..FITS {
                run(&mut pass, 6, at, n - 1, 64);
                at += 1;
            }
            run(&mut pass, 7, at, n, 64);
        }
        queue.submit([enc.finish()]);
    }
    commands.insert_resource(Bvh(out));
    held.key = key;
    held.built_at = Some(held.changes);
    crate::spent(1, t0);
    crate::TLAS_BUILT[0].fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    crate::TLAS_BUILT[1].store(parts.len() as u64, std::sync::atomic::Ordering::Relaxed);
    crate::debug_once(&format!("bvh built: {} instances, {n} triangles", parts.len()));
}

/// RAEA_RT_SOFT_CHECK: a million rays through the TLAS and raea's own scene each time the scene is built, and how they
/// agree, said on stderr. Waits for the GPU: a check, not a render.
pub(crate) fn check(bvh: Option<Res<Bvh>>, scene: Option<Res<crate::Scene>>, p: Option<Res<Pipelines>>, cache: Res<PipelineCache>, device: Res<RenderDevice>, queue: Res<RenderQueue>, mut done: Local<Option<BufferId>>) {
    let (Some(bvh), Some(scene), Some(p)) = (bvh, scene, p) else { return };
    let Some((layout, id)) = &p.check else { return };
    if *done == Some(bvh.0.id()) {
        return;
    }
    let Some(pipeline) = cache.get_compute_pipeline(*id) else { return };
    *done = Some(bvh.0.id());
    let tally = device.create_buffer(&BufferDescriptor { label: Some("raea rt check"), size: 32, usage: BufferUsages::STORAGE | BufferUsages::COPY_SRC | BufferUsages::COPY_DST, mapped_at_creation: false });
    let read = device.create_buffer(&BufferDescriptor { label: Some("raea rt check read"), size: 32, usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST, mapped_at_creation: false });
    let group = device.create_bind_group("raea_rt_check", &cache.get_bind_group_layout(layout), &BindGroupEntries::sequential((tally.as_entire_binding(), bvh.0.as_entire_binding(), scene.0.as_binding())));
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
