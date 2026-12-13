//! raea GI's world cache, its buffers and passes (docs/realism.feature LT3; cache.wesl, compact.wesl, and gi.wesl's
//! `learn` and `blend`): 2^20 cells of 88 bytes (88 MiB) on the surfaces rays hit. Each frame, before the probes, every
//! cell ages and the live ones are listed (compact.wesl); about RAEA_GI_UPDATES of them (40000) learn one bounce more
//! and take it into their means. The probes then read it where their rays hit (gi.wesl). The list's length becomes the
//! update's dispatch on the GPU: wgpu won't take a buffer as a dispatch's arguments while that dispatch binds it for
//! writing, so the arguments are copied out between the two passes (`args`), as Solari's world cache does.
//! RAEA_GI_CELL: the smallest cell (m, 0.5; Solari's 0.15 suits screen pixels, but 131072 probe rays a frame filled all
//! 2^20 cells on Berlin's walk, where 0.5 peaks at 480k and costs 0.51 ms against 0.93). RAEA_GI_CELL_DOUBLE: the
//! distance from the eye over which a cell's size doubles (m, 15). RAEA_GI_HISTORY: the most frames a cell's mean holds
//! (32).

use bevy::render::diagnostic::{DiagnosticsRecorder, RecordDiagnostics};
use bevy::{
    prelude::*,
    render::{
        render_resource::{
            binding_types::{storage_buffer_sized, uniform_buffer},
            *,
        },
        renderer::RenderDevice,
    },
};

/// cells in all: 1024 blocks of 1024 (cache.wesl's CELLS; compact.wesl lists them in two levels)
pub(crate) const CELLS: u64 = 1 << 20;

/// the cache's buffers in binding order, each `(label, bytes)`: a cell's 112 bytes are a checksum, a life, its light,
/// where it is and its side, its light's change, its place in the list's block sum, its place in the list, its new
/// light, how much of the time it sees the sun, the point and spot lights' share of its light (so a pixel can take
/// those out: raea-sys-gi, whose raster draws them), and how open it is to the sky
const BUFFERS: [(&str, u64); 14] = [
    ("raea gi cache checksums", 4 * CELLS),
    ("raea gi cache life", 4 * CELLS),
    ("raea gi cache radiance", 16 * CELLS),
    ("raea gi cache cells", 32 * CELLS),
    ("raea gi cache deltas", 4 * CELLS),
    ("raea gi cache a", 4 * CELLS),
    ("raea gi cache b", 4 * (CELLS / 1024)),
    ("raea gi cache live", 4 * CELLS),
    ("raea gi cache count", 4),
    ("raea gi cache dispatch", 16),
    ("raea gi cache learned", 16 * CELLS),
    ("raea gi cache sunlit", 4 * CELLS),
    ("raea gi cache lamplit", 16 * CELLS),
    ("raea gi cache open", 8 * CELLS),
];
/// where the list's length and its dispatch are among BUFFERS
pub(crate) const COUNT: usize = 8;
const DISPATCH: usize = 9;

/// cache.wesl's Upkeep: the eye; the smallest cell, the distance a cell's size doubles over, the most frames a mean
/// holds; the frame's salt, the cells a frame aims to update, 1 to forget every mean
#[derive(ShaderType, Clone, Copy)]
pub(crate) struct Upkeep {
    eye: Vec4,
    size: Vec4,
    run: UVec4,
}

impl Upkeep {
    pub(crate) fn new(eye: Vec3, frame: u32, reset: bool) -> Self {
        let updates = std::env::var("RAEA_GI_UPDATES").ok().and_then(|v| v.parse().ok()).unwrap_or(40000u32);
        let hold = matches!(crate::bake::mode(), crate::bake::Mode::Hold(_));
        let [cell, double, history] = crate::bake::cell_rule();
        Upkeep {
            eye: eye.extend(0.0),
            size: Vec4::new(cell, double, history, 0.0),
            // held: nothing learns, nothing forgets, nothing ages (compact.wesl `decay`)
            run: UVec4::new(frame.wrapping_mul(0x9e37_79b9), if hold { 0 } else { updates }, (reset && !hold) as u32, hold as u32),
        }
    }
}

/// The cache's buffers as BUFFERS has them: their labels and sizes, which a baked file's header lists (bake.rs)
pub(crate) fn layout_of() -> Vec<(&'static str, u64)> {
    BUFFERS.to_vec()
}

/// the cache's bindings: group 1 of every pass that reads or keeps it (raea-sys-gi's screen pass among them)
pub fn layout() -> BindGroupLayoutDescriptor {
    let s = || storage_buffer_sized(false, None);
    // a frame pass reads it too (raea-sys-framepass SceneGroups)
    BindGroupLayoutDescriptor::new("raea_gi_cache_layout", &BindGroupLayoutEntries::sequential(ShaderStages::COMPUTE | ShaderStages::FRAGMENT, (s(), s(), s(), s(), s(), s(), s(), s(), s(), s(), s(), s(), s(), s(), uniform_buffer::<Upkeep>(false))))
}

/// the cache's passes, in the order they run
pub(crate) const PASSES: usize = 11;
pub(crate) struct Passes(pub [CachedComputePipelineId; PASSES]);

/// decay, the two sums and the list (compact.wesl), then the update's wave and blend (gi.wesl), each on the probes'
/// group 0, the cache's group 1 and the wave's group 2
pub(crate) fn queue(cache: &PipelineCache, assets: &AssetServer, layouts: &[BindGroupLayoutDescriptor], defs: &[bevy::shader::ShaderDefVal]) -> Passes {
    let (compact, gi) = (assets.load("embedded://raea_sys_rt/compact.wesl"), assets.load("embedded://raea_sys_rt/gi.wesl"));
    let layouts = [layouts, &[wave_layout()]].concat();
    let entries = [(&compact, "decay"), (&compact, "scan_cells"), (&compact, "scan_blocks"), (&compact, "list")].into_iter().chain(["learn_rays", "wave_args", "trace_rays", "shade", "trace_last", "finish", "blend"].map(|e| (&gi, e)));
    let ids: Vec<_> = entries.map(|(shader, entry)| pipeline(cache, "raea_gi_cache", &layouts, shader, entry, defs.to_vec())).collect();
    Passes(ids.try_into().unwrap())
}

/// the update's wave (gi.wesl's group 2): its rays, their hits, the cells it lists, and its count and dispatches
pub(crate) fn wave_layout() -> BindGroupLayoutDescriptor {
    let s = || storage_buffer_sized(false, None);
    BindGroupLayoutDescriptor::new("raea_gi_wave_layout", &BindGroupLayoutEntries::sequential(ShaderStages::COMPUTE, (s(), s(), s(), s())))
}

/// the cells a wave takes at most (gi.wesl WAVE)
const WAVE: u64 = 131072;

/// One of raea GI's compute passes: `entry` of `shader` over `layouts` with `shader_defs` (bvh.rs `defs`), labelled
/// `{label}_{entry}`.
pub(crate) fn pipeline(cache: &PipelineCache, label: &str, layouts: &[BindGroupLayoutDescriptor], shader: &Handle<Shader>, entry: &str, shader_defs: Vec<bevy::shader::ShaderDefVal>) -> CachedComputePipelineId {
    cache.queue_compute_pipeline(ComputePipelineDescriptor { label: Some(format!("{label}_{entry}").into()), layout: layouts.to_vec(), shader: shader.clone(), entry_point: Some(entry.to_owned().into()), shader_defs, ..default() })
}

/// The cache's buffers (zeroed: every cell empty) and the update's arguments, copied from the list's; the wave's
/// buffers (wave_layout) and its dispatches, copied from its own.
pub(crate) struct Buffers {
    pub all: Vec<Buffer>,
    args: Buffer,
    pub wave: Vec<Buffer>,
    wave_args: Buffer,
}

pub(crate) fn buffers(device: &RenderDevice) -> Buffers {
    let make = |label: &str, size: u64, usage: BufferUsages| device.create_buffer(&BufferDescriptor { label: Some(label), size, usage, mapped_at_creation: false });
    let storage = BufferUsages::STORAGE | BufferUsages::COPY_DST | BufferUsages::COPY_SRC;
    let all = BUFFERS.map(|(label, size)| make(label, size, storage)).to_vec();
    let wave = [("raea gi wave rays", 128 * WAVE), ("raea gi wave hits", 128 * WAVE), ("raea gi wave cells", 64 * WAVE), ("raea gi wave count", 32)].map(|(label, size)| make(label, size, storage)).to_vec();
    Buffers { all, args: make("raea gi cache args", 16, BufferUsages::INDIRECT | BufferUsages::COPY_DST), wave, wave_args: make("raea gi wave args", 32, BufferUsages::INDIRECT | BufferUsages::COPY_DST) }
}

pub(crate) fn bind_wave(device: &RenderDevice, layout: &BindGroupLayout, b: &Buffers) -> BindGroup {
    device.create_bind_group("raea_gi_wave", layout, &BindGroupEntries::sequential((b.wave[0].as_entire_binding(), b.wave[1].as_entire_binding(), b.wave[2].as_entire_binding(), b.wave[3].as_entire_binding())))
}

pub(crate) fn bind(device: &RenderDevice, layout: &BindGroupLayout, b: &Buffers, upkeep: BindingResource) -> BindGroup {
    // the buffers in order, then the upkeep uniform
    let resources = b.all.iter().map(|b| b.as_entire_binding()).chain([upkeep]);
    let entries: Vec<BindGroupEntry> = resources.enumerate().map(|(i, resource)| BindGroupEntry { binding: i as u32, resource }).collect();
    device.create_bind_group("raea_gi_cache", layout, &entries)
}

/// a compute pass with every group of the cache's set
fn begin<'a>(enc: &'a mut wgpu::CommandEncoder, label: &'static str, writes: Option<wgpu::ComputePassTimestampWrites<'a>>, groups: [&BindGroup; 3]) -> wgpu::ComputePass<'a> {
    let mut pass = enc.begin_compute_pass(&ComputePassDescriptor { label: Some(label), timestamp_writes: writes });
    for (i, g) in groups.into_iter().enumerate() {
        pass.set_bind_group(i as u32, g, &[]);
    }
    pass
}

/// A frame of the cache into `enc`: the upkeep pass, the update's arguments copied out, the wave's cells and rays, its
/// dispatches copied out, then its traces, shading and the blend. Every group is set on each; `times` are the
/// timestamps at the upkeep's start and the update's end. With `rec`, each of its three passes is timed as its own in
/// the run's pass timings (raea/pass/cache_upkeep, cache_rays, cache_update: renderer step 2).
pub(crate) fn run(enc: &mut wgpu::CommandEncoder, p: &[&ComputePipeline; PASSES], groups: [&BindGroup; 3], b: &Buffers, times: Option<(&wgpu::QuerySet, u32)>, rec: Option<&DiagnosticsRecorder>) {
    let blocks = (CELLS / 1024) as u32;
    spanned(enc, rec, "raea/pass/cache_upkeep", |enc| {
        let writes = times.map(|(set, at)| wgpu::ComputePassTimestampWrites { query_set: set, beginning_of_pass_write_index: Some(at), end_of_pass_write_index: None });
        let mut pass = begin(enc, "raea_gi_cache_upkeep", writes, groups);
        for (pipeline, n) in [(p[0], blocks), (p[1], blocks), (p[2], 1), (p[3], blocks)] {
            pass.set_pipeline(pipeline);
            pass.dispatch_workgroups(n, 1, 1);
        }
    });
    enc.copy_buffer_to_buffer(&b.all[DISPATCH], 0, &b.args, 0, 12);
    enc.clear_buffer(&b.wave[3], 0, None);
    spanned(enc, rec, "raea/pass/cache_rays", |enc| {
        let mut pass = begin(enc, "raea_gi_cache_rays", None, groups);
        pass.set_pipeline(p[4]);
        pass.dispatch_workgroups_indirect(&b.args, 0);
        pass.set_pipeline(p[5]);
        pass.dispatch_workgroups(1, 1, 1);
    });
    enc.copy_buffer_to_buffer(&b.wave[3], 4, &b.wave_args, 0, 24);
    spanned(enc, rec, "raea/pass/cache_update", |enc| {
        let writes = times.map(|(set, at)| wgpu::ComputePassTimestampWrites { query_set: set, beginning_of_pass_write_index: None, end_of_pass_write_index: Some(at + 1) });
        let mut pass = begin(enc, "raea_gi_cache_update", writes, groups);
        for (pipeline, args, at) in [(p[6], &b.wave_args, 0), (p[7], &b.wave_args, 12), (p[8], &b.wave_args, 12), (p[9], &b.wave_args, 12), (p[10], &b.args, 0)] {
            pass.set_pipeline(pipeline);
            pass.dispatch_workgroups_indirect(args, at);
        }
    });
}

/// `record` into `enc`, timed as `name` in the run's pass timings when there's a recorder
pub(crate) fn spanned(enc: &mut wgpu::CommandEncoder, rec: Option<&DiagnosticsRecorder>, name: &'static str, record: impl FnOnce(&mut wgpu::CommandEncoder)) {
    let span = rec.map(|r| r.time_span(enc, name));
    record(enc);
    if let Some(s) = span {
        s.end(enc);
    }
}
