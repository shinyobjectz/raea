//! raealism's screen side (docs/realism.feature LT8, D6): the indirect diffuse light each pixel gets, drawn by the main
//! pass in place of the irradiance volume, the environment map's diffuse and the ambient light (raea's bevy_pbr
//! RaeaGiScreen, the mesh view group's binding 41, read texel for pixel: no sampler, so a hooked material at Metal's 16
//! keeps building, where Bevy's irradiance volume took a 17th).
//!
//! Screen probes (probes.wesl): one every 16 pixels, on the surface its tile shows, tracing 16 rays a frame through
//! raea-sys-rt's ray scene with gi.wesl's own functions, a hit lit by what the world cache has learned there; each
//! keeps a running mean, its history found where it stood last frame, and is filtered with its neighbours on its own
//! surface (probe space). The screen pass (screen.wesl) fills the pixels between from the four probes around each, by
//! depth and normal; where none is on a pixel's surface (a thing smaller
//! than a tile), it reads the cache at the pixel's own surface less the sun's share (LT3's measuring step), and where
//! that cell is new the main pass draws Bevy's own light. Not yet (LT8): the screen trace before the TLAS, a quarter
//! of the probes refreshed a frame.
//!
//! On with RAEA_GI=1, on every 3D camera, which gets its depth and normal prepasses, with MSAA off. The screen passes'
//! GPU milliseconds go into RAEA_GI_STATS beside the cache's (raea-sys-rt gi.rs SCREEN_MS), a frame timed at a time.

use bevy::{
    core_pipeline::{
        prepass::{DepthPrepass, NormalPrepass, ViewPrepassTextures},
        schedule::Core3d,
        Core3dSystems,
    },
    diagnostic::FrameCount,
    pbr::RaeaGiScreen,
    platform::collections::HashMap,
    prelude::*,
    render::{
        camera::ExtractedCamera,
        extract_component::{ExtractComponent, ExtractComponentPlugin},
        render_resource::{
            binding_types::{storage_buffer_read_only_sized, storage_buffer_sized, texture_2d, texture_depth_2d, texture_storage_2d, uniform_buffer, uniform_buffer_sized},
            *,
        },
        renderer::{RenderContext, RenderDevice, ViewQuery},
        texture::{CachedTexture, TextureCache},
        view::{ExtractedView, ViewUniform, ViewUniformOffset, ViewUniforms},
        Render, RenderApp, RenderStartup, RenderSystems,
    },
};
use std::sync::{
    atomic::{AtomicU8, Ordering},
    Arc,
};

use raea_sys_rt::gi::WorldCache;

/// A camera whose pixels take raealism's light (RAEA_GI=1). Brings the prepasses it reads.
#[derive(Component, Clone, Copy, Default, ExtractComponent)]
#[extract_app(bevy::render::RenderApp)]
#[require(DepthPrepass, NormalPrepass)]
pub struct GiScreen;

/// the screen's format: the light arriving (rgb), and 1 where a cell had any (a)
const FORMAT: TextureFormat = TextureFormat::Rgba16Float;

pub fn install(app: &mut App) {
    if std::env::var("RAEA_GI").as_deref() != Ok("1") {
        return;
    }
    bevy::shader::load_shader_library!(app, "frame.wesl");
    bevy::asset::embedded_asset!(app, "probes.wesl");
    bevy::asset::embedded_asset!(app, "screen.wesl");
    bevy::asset::embedded_asset!(app, "direct.wesl");
    bevy::asset::embedded_asset!(app, "reflect.wesl");
    bevy::asset::embedded_asset!(app, "bounce.wesl");
    bevy::asset::embedded_asset!(app, "accumulate.wesl");
    app.add_plugins(ExtractComponentPlugin::<GiScreen>::default()).add_systems(PostUpdate, cameras);
    let Some(render) = app.get_sub_app_mut(RenderApp) else { return };
    render
        .init_resource::<Kept>()
        .add_systems(RenderStartup, (init, clock, native))
        .add_systems(Render, textures.in_set(RenderSystems::PrepareResources))
        .add_systems(Core3d, draw.after(Core3dSystems::Prepass).before(Core3dSystems::MainPass));
}

/// Every 3D camera takes the screen's light, single-sampled: PrepassRead keeps MSAA off and the prepasses on whatever
/// the camera's row says (raea-sys-post's msaa_for_3d and sync).
fn cameras(mut commands: Commands, q: Query<Entity, (With<Camera3d>, Without<GiScreen>)>) {
    for e in &q {
        commands.entity(e).insert((GiScreen, raea_sys_compose::passes::PrepassRead, Msaa::Off));
    }
}

/// pixels a probe, across and down (frame.wesl's TILE); bytes a probe (its Probe: three vec4s)
const TILE: u32 = 16;
const PROBE_BYTES: u64 = 48;

/// a view's screen, its probes (this frame's, last frame's, and this frame's filtered) and this frame's parameters
#[derive(Component)]
struct GiFrame {
    screen: CachedTexture,
    /// each pixel's mirror ray's light (reflect.wesl)
    reflect: CachedTexture,
    params: Buffer,
    now: Buffer,
    then: Buffer,
    soft: Buffer,
    probes: u32,
    /// direct.wesl's reservoirs: this frame's draws, last frame's merged, this frame's merged
    res: [Buffer; 3],
    /// accumulate.wesl's light and reflection: last frame's (read) and this frame's (written, what the main pass reads)
    then_hist: [TextureView; 2],
    now_hist: [TextureView; 2],
    /// direct.wesl's light tiles (frame.wesl's tile_lights)
    light_tiles: Buffer,
    res_light: Buffer,
}

/// Each view's probes between frames: how many across and down, the two buffers they swap between, which is this
/// frame's, the filtered probes, and the view's clip_from_world last frame.
#[derive(Resource, Default)]
struct Kept(HashMap<Entity, Probes>);
struct Probes {
    tiles: UVec2,
    a: Buffer,
    b: Buffer,
    soft: Buffer,
    flip: bool,
    then_clip: Option<Mat4>,
    /// a reservoir a pixel (direct.wesl): the draws, and the two merged ones swapped each frame; the pixels they're for
    res: [Buffer; 3],
    pixels: UVec2,
    /// accumulate.wesl's histories, the light and the reflection, two of each swapped each frame (a, then b)
    hist: [TextureView; 4],
    /// direct.wesl's light tiles, refilled each frame
    light_tiles: Buffer,
    /// each pixel's shaded direct light (frame.wesl's res_light), 8 bytes a pixel
    res_light: Buffer,
}

/// bytes a pixel's reservoir (frame.wesl's Reservoir: five vec4s)
const RESERVOIR_BYTES: u64 = 32;
/// direct.wesl's light tiles, LIGHT_TILES x LIGHT_TILE in frame.wesl, 32 bytes each
const TILE_LIGHTS: u64 = 128 * 1024;

fn probes(device: &RenderDevice, tiles: UVec2, pixels: UVec2) -> Probes {
    let hist = ["raea_gi_light_a", "raea_gi_reflect_a", "raea_gi_light_b", "raea_gi_reflect_b"].map(|label| device.create_texture(&target(label, pixels)).create_view(&default()));
    let buffer = |label, size| device.create_buffer(&BufferDescriptor { label: Some(label), size, usage: BufferUsages::STORAGE, mapped_at_creation: false });
    // the probe buffers also hold bounce.wesl's reservoirs, one every 2x2 pixels, 48 bytes as a probe
    let halves = (pixels + UVec2::ONE) / 2;
    let (p, r) = ((tiles.x * tiles.y).max(halves.x * halves.y) as u64 * PROBE_BYTES, (pixels.x * pixels.y) as u64 * RESERVOIR_BYTES);
    let res = [buffer("raea_gi_draws", r), buffer("raea_gi_reservoirs_a", r), buffer("raea_gi_reservoirs_b", r)];
    Probes { tiles, a: buffer("raea_gi_probes_a", p), b: buffer("raea_gi_probes_b", p), soft: buffer("raea_gi_probes_soft", p), flip: false, then_clip: None, res, pixels, hist, light_tiles: buffer("raea_gi_light_tiles", TILE_LIGHTS * 32), res_light: buffer("raea_gi_direct_light", (pixels.x * pixels.y) as u64 * 8) }
}

/// frame.wesl's Params: toward the sun, the sun's light (lux), the run (the frame's salt, probes across and down, 1
/// when last frame's probes are there to take from), and last frame's clip_from_world
const PARAMS_BYTES: u64 = 112;

/// Each view's screen, at its target's size, its probes and the lighting's binding to the screen. None until the world
/// cache has run (its first frame), so the main pass draws Bevy's own light until then.
#[allow(clippy::too_many_arguments)]
fn textures(
    mut commands: Commands,
    mut cache: ResMut<TextureCache>,
    mut kept: ResMut<Kept>,
    device: Res<RenderDevice>,
    frame: Res<FrameCount>,
    world: Option<Res<WorldCache>>,
    clock: Option<Res<Clock>>,
    views: Query<(Entity, &ExtractedCamera, &ExtractedView), With<GiScreen>>,
) {
    if let Some(c) = clock {
        c.read();
    }
    let Some(world) = world else { return };
    kept.0.retain(|e, _| views.contains(*e));
    let (d, l) = (world.sun_dir, world.sun_light);
    for (e, camera, view) in &views {
        let Some(size) = camera.physical_target_size else { continue };
        let tiles = (size + UVec2::splat(TILE - 1)) / TILE;
        let kept = kept.0.entry(e).or_insert_with(|| probes(&device, tiles, size));
        if kept.tiles != tiles || kept.pixels != size {
            *kept = probes(&device, tiles, size);
        }
        kept.flip = !kept.flip;
        let (now, then) = if kept.flip { (kept.a.clone(), kept.b.clone()) } else { (kept.b.clone(), kept.a.clone()) };
        let [draws, ra, rb] = kept.res.clone();
        let res = if kept.flip { [draws, rb, ra] } else { [draws, ra, rb] };
        let clip = view.clip_from_world.unwrap_or_else(|| view.clip_from_view * Mat4::from(view.world_from_view.affine().inverse()));
        let then_clip = kept.then_clip.replace(clip);
        // the fourth word: RAEA_GI_VIEW, one part of the light alone (1 the emitters' direct light, 2 the rest; 3 "up" the ray scene's check, screen.wesl; 4 "rough" the reflections' roughness, accumulate.wesl)
        let part = match std::env::var("RAEA_GI_VIEW").as_deref() { Ok("direct") => 1u32, Ok("indirect") => 2, Ok("up") => 3, Ok("rough") => 4, Ok("history") => 5, Ok("remember") => 6, Ok("roughv") => 7, _ => 0 };
        let mut words = vec![d.x.to_bits(), d.y.to_bits(), d.z.to_bits(), part, l.x.to_bits(), l.y.to_bits(), l.z.to_bits(), std::env::var("RAEA_GI_TEST").ok().and_then(|v| v.parse().ok()).unwrap_or(0u32), frame.0.wrapping_mul(0x9e37_79b9), tiles.x, tiles.y, then_clip.is_some() as u32];
        words.extend(then_clip.unwrap_or(clip).to_cols_array().map(f32::to_bits));
        let bytes: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        let reflect = cache.get(&device, target("raea_gi_reflect", size));
        let screen = cache.get(&device, target("raea_gi_screen", size));
        let [la, ra, lb, rb] = kept.hist.clone();
        let (now_hist, then_hist) = if kept.flip { ([la, ra], [lb, rb]) } else { ([lb, rb], [la, ra]) };
        let params = device.create_buffer_with_data(&BufferInitDescriptor { label: Some("raea_gi_screen_params"), contents: &bytes, usage: BufferUsages::UNIFORM });
        commands.entity(e).insert((RaeaGiScreen(now_hist[0].clone(), now_hist[1].clone()), GiFrame { screen, reflect, params, now, then, soft: kept.soft.clone(), probes: tiles.x * tiles.y, res, then_hist, now_hist, light_tiles: kept.light_tiles.clone(), res_light: kept.res_light.clone() }));
    }
}

/// a screen-sized texture the passes write and the main pass (or the next frame) reads
fn target(label: &'static str, size: UVec2) -> TextureDescriptor<'static> {
    TextureDescriptor {
        label: Some(label),
        size: Extent3d { width: size.x, height: size.y, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: FORMAT,
        usage: TextureUsages::STORAGE_BINDING | TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    }
}

#[derive(Resource)]
struct GiPipeline {
    layout: BindGroupLayoutDescriptor,
    /// direct.wesl's light tiles, before `initial`
    presample: CachedComputePipelineId,
    /// direct.wesl's shadow rays, after `spatial`
    shade: CachedComputePipelineId,
    /// accumulate.wesl's own group, and its pass
    acc_layout: BindGroupLayoutDescriptor,
    accumulate: CachedComputePipelineId,
    probes: CachedComputePipelineId,
    filter: CachedComputePipelineId,
    screen: CachedComputePipelineId,
    /// direct.wesl: each pixel's draws and its history, then its neighbours
    initial: CachedComputePipelineId,
    spatial: CachedComputePipelineId,
    /// reflect.wesl: each pixel's mirror ray
    reflect: CachedComputePipelineId,
    /// bounce.wesl, ReSTIR GI in the probes' place: its draws and history, its neighbours, each pixel's light
    bounce: [CachedComputePipelineId; 3],
}

fn init(mut commands: Commands, assets: Res<AssetServer>, cache: Res<PipelineCache>) {
    let layout = BindGroupLayoutDescriptor::new(
        "raea_gi_screen_layout",
        &BindGroupLayoutEntries::sequential(
            ShaderStages::COMPUTE,
            (
                uniform_buffer::<ViewUniform>(true),
                texture_depth_2d(),
                texture_2d(TextureSampleType::Float { filterable: false }),
                texture_storage_2d(FORMAT, StorageTextureAccess::WriteOnly),
                storage_buffer_sized(false, None),
                storage_buffer_read_only_sized(false, None),
                uniform_buffer_sized(false, core::num::NonZero::new(PARAMS_BYTES)),
                storage_buffer_sized(false, None),
                // direct.wesl's reservoirs (frame.wesl's res_scratch, res_then, res_now)
                storage_buffer_sized(false, None),
                storage_buffer_read_only_sized(false, None),
                storage_buffer_sized(false, None),
                // reflect.wesl's mirror rays
                texture_storage_2d(FORMAT, StorageTextureAccess::WriteOnly),
                // direct.wesl's light tiles
                storage_buffer_sized(false, None),
                // last frame's accumulated reflection, whose alpha keeps each surface's roughness (reflect.wesl)
                texture_2d(TextureSampleType::Float { filterable: false }),
                // each pixel's shaded direct light (direct.wesl `spatial`, read by screen.wesl)
                storage_buffer_sized(false, None),
            ),
        ),
    );
    // group 0 is gi.wesl's (its TLAS, sky and records), group 1 the world cache's (raea-sys-rt cache.rs), both bound as
    // raea-sys-rt bound them this frame; group 2 is frame.wesl's
    let layouts = vec![raea_sys_rt::gi::layout(), raea_sys_rt::cache::layout(), layout.clone()];
    let [probes, filter, screen, initial, spatial, reflect, presample, shade, b_initial, b_spatial, b_resolve] = [("probes", "main"), ("probes", "pool"), ("screen", "main"), ("direct", "initial"), ("direct", "spatial"), ("reflect", "main"), ("direct", "presample"), ("direct", "shade"), ("bounce", "initial"), ("bounce", "spatial"), ("bounce", "resolve")].map(|(file, entry)| {
        cache.queue_compute_pipeline(ComputePipelineDescriptor {
            label: Some(format!("raea_gi_{file}_{entry}").into()),
            layout: layouts.clone(),
            shader: assets.load(format!("embedded://raea_sys_gi/{file}.wesl")),
            entry_point: Some(entry.into()),
            ..default()
        })
    });
    let unfiltered = || texture_2d(TextureSampleType::Float { filterable: false });
    let acc_layout = BindGroupLayoutDescriptor::new(
        "raea_gi_accumulate_layout",
        &BindGroupLayoutEntries::sequential(
            ShaderStages::COMPUTE,
            (
                uniform_buffer_sized(false, core::num::NonZero::new(PARAMS_BYTES)),
                storage_buffer_read_only_sized(false, None),
                storage_buffer_read_only_sized(false, None),
                unfiltered(),
                unfiltered(),
                unfiltered(),
                unfiltered(),
                texture_storage_2d(FORMAT, StorageTextureAccess::WriteOnly),
                texture_storage_2d(FORMAT, StorageTextureAccess::WriteOnly),
            ),
        ),
    );
    let accumulate = cache.queue_compute_pipeline(ComputePipelineDescriptor {
        label: Some("raea_gi_accumulate".into()),
        layout: vec![acc_layout.clone()],
        shader: assets.load("embedded://raea_sys_gi/accumulate.wesl"),
        entry_point: Some("main".into()),
        ..default()
    });
    commands.insert_resource(GiPipeline { layout, acc_layout, accumulate, probes, filter, screen, initial, spatial, reflect, presample, shade, bounce: [b_initial, b_spatial, b_resolve] });
}

/// Each view's probes, then its screen, from its prepasses and this frame's world cache, before the main pass reads it.
fn draw(
    view: ViewQuery<(&ViewPrepassTextures, &ViewUniformOffset, &GiFrame)>,
    pipeline: Option<Res<GiPipeline>>,
    native: Option<Res<Native>>,
    scene: Option<Res<raea_sys_rt::Scene>>,
    emitters: Option<Res<raea_sys_rt::emitters::EmitterBuf>>,
    queue: Res<bevy::render::renderer::RenderQueue>,
    world: Option<Res<WorldCache>>,
    uniforms: Res<ViewUniforms>,
    cache: Res<PipelineCache>,
    clock: Option<Res<Clock>>,
    mut told: Local<bool>,
    mut ctx: RenderContext,
) {
    let (Some(p), Some(world), Some(view_binding)) = (pipeline, world, uniforms.uniforms.binding()) else { return };
    let (prepass, offset, f) = view.into_inner();
    // a pipeline that failed to build says so once: otherwise the frame quietly draws Bevy's own light (11-18: a WGSL
    // reserved word in probes.wesl measured as raster)
    if !*told && [p.probes, p.filter, p.screen, p.initial, p.spatial, p.reflect, p.accumulate, p.presample, p.shade, p.bounce[0], p.bounce[1], p.bounce[2]].iter().any(|id| matches!(cache.get_compute_pipeline_state(*id), CachedPipelineState::Err(_))) {
        *told = true;
        eprintln!("raealism: effect dropped (gi-pipeline): a raealism shader failed to build (its error is in the log above); the main pass draws Bevy's own light");
    }
    let (Some(probes), Some(filter), Some(screen), Some(initial), Some(spatial), Some(reflect), Some(accumulate), Some(presample), Some(shade)) = (
        cache.get_compute_pipeline(p.probes),
        cache.get_compute_pipeline(p.filter),
        cache.get_compute_pipeline(p.screen),
        cache.get_compute_pipeline(p.initial),
        cache.get_compute_pipeline(p.spatial),
        cache.get_compute_pipeline(p.reflect),
        cache.get_compute_pipeline(p.accumulate),
        cache.get_compute_pipeline(p.presample),
        cache.get_compute_pipeline(p.shade),
    ) else {
        return;
    };
    // the bounce by ReSTIR GI (bounce.wesl) in the probes' stages, or the probes (RAEA_GI_BOUNCE=probes)
    let restir = std::env::var("RAEA_GI_BOUNCE").as_deref() == Ok("restir");
    let (probes, filter, screen) = if restir {
        let [Some(a), Some(b), Some(c)] = p.bounce.map(|id| cache.get_compute_pipeline(id)) else { return };
        (a, b, c)
    } else {
        (probes, filter, screen)
    };
    let (Some(depth), Some(normal)) = (prepass.depth_only_view(), prepass.normal_view()) else { return };
    let group = ctx.render_device().create_bind_group(
        "raea_gi_screen",
        &cache.get_bind_group_layout(&p.layout),
        &BindGroupEntries::sequential((view_binding, depth, normal, &f.screen.default_view, f.now.as_entire_binding(), f.then.as_entire_binding(), f.params.as_entire_binding(), f.soft.as_entire_binding(), f.res[0].as_entire_binding(), f.res[1].as_entire_binding(), f.res[2].as_entire_binding(), &f.reflect.default_view, f.light_tiles.as_entire_binding(), &f.then_hist[1], f.res_light.as_entire_binding())),
    );
    let size = f.screen.texture.size();
    // timed when the last timed frame's times are read
    let timed = clock.filter(|c| c.step.load(Ordering::Acquire) == IDLE);
    let acc = ctx.render_device().create_bind_group(
        "raea_gi_accumulate",
        &cache.get_bind_group_layout(&p.acc_layout),
        &BindGroupEntries::sequential((f.params.as_entire_binding(), f.res[2].as_entire_binding(), f.res[1].as_entire_binding(), &f.screen.default_view, &f.reflect.default_view, &f.then_hist[0], &f.then_hist[1], &f.now_hist[0], &f.now_hist[1])),
    );
    // each stage a pass of its own, stamped at its start and end (the clock's STAGES), so RAEA_GI_STAGES can say what
    // each costs; RAEA_GI_SKIP=initial,spatial,... leaves stages out (the picture is then wrong)
    let skip = std::env::var("RAEA_GI_SKIP").unwrap_or_default();
    let (px, py) = (size.width.div_ceil(8), size.height.div_ceil(8));
    // direct.wesl `shade` in Metal's own ray tracing (shade.metal), where there is one and the scene's TLAS and emitters
    // are up: its own group, made each frame from them
    let test = std::env::var("RAEA_GI_TEST").ok().and_then(|v| v.parse().ok()).unwrap_or(0u32);
    let metal = match (&native, &scene, &emitters) {
        (Some(n), Some(scene), Some(em)) => {
            let words = [size.width, size.height, (em.0.size() / 64) as u32, test];
            queue.write_buffer(&n.params, 0, &words.iter().flat_map(|w| w.to_le_bytes()).collect::<Vec<u8>>());
            let group = ctx.render_device().wgpu_device().create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("raea_gi_shade_metal"),
                layout: &n.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::AccelerationStructure(&scene.0) },
                    wgpu::BindGroupEntry { binding: 1, resource: em.0.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: f.res[2].as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 3, resource: f.res_light.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 4, resource: n.params.as_entire_binding() },
                ],
            });
            if std::env::var_os("RAEA_RT_DEBUG").is_some() { eprintln!("raealism: shade.metal dispatched"); }
            Some((&n.pipeline, group))
        }
        _ => None,
    };
    let (hx, hy) = (size.width.div_ceil(2).div_ceil(8), size.height.div_ceil(2).div_ceil(8));
    let (probe_dims, pool_dims) = if restir { ((hx, hy), (hx, hy)) } else { ((f.probes.div_ceil(4), 1), (f.probes.div_ceil(64), 1)) };
    let enc = ctx.command_encoder();
    let stages = [("presample", presample, ((TILE_LIGHTS / 64) as u32, 1)), ("initial", initial, (px, py)), ("spatial", spatial, (px, py)), ("shade", shade, (px, py)), ("probes", probes, probe_dims), ("pool", filter, pool_dims), ("screen", screen, (px, py)), ("reflect", reflect, (size.width.div_ceil(16), size.height.div_ceil(16))), ("accumulate", accumulate, (px, py))];
    // a pass a stage only when timed apart (a pass costs its own start and end); else the stages share one, and the
    // accumulation (it reads what they wrote, by its own group) has the other
    let apart = std::env::var_os("RAEA_GI_STAGES").is_some();
    let last = stages.len() - 1;
    let mut pass: Option<wgpu::ComputePass<'static>> = None;
    for (k, (name, pipe, dims)) in stages.into_iter().enumerate() {
        if apart || k == 0 || k == last {
            drop(pass.take());
            // apart, each pass is stamped at both ends; together, the first at its start and the last at its end
            let (b, e) = if apart { (Some(2 * k as u32), Some(2 * k as u32 + 1)) } else if k == 0 { (Some(0), None) } else { (None, Some(2 * STAGES as u32 - 1)) };
            let writes = timed.as_ref().map(|c| wgpu::ComputePassTimestampWrites { query_set: &c.set, beginning_of_pass_write_index: b, end_of_pass_write_index: e });
            pass = Some(enc.begin_compute_pass(&ComputePassDescriptor { label: Some(if apart { name } else if k == 0 { "raea_gi_screen" } else { "raea_gi_accumulate" }), timestamp_writes: writes }).forget_lifetime());
        }
        let pass = pass.as_mut().unwrap();
        if name == "shade"
            && let Some((pipe, group)) = &metal
        {
            if !skip.split(',').any(|s| s == name) {
                pass.set_pipeline(pipe);
                pass.set_bind_group(0, group, &[]);
                pass.dispatch_workgroups(dims.0, dims.1, 1);
            }
            continue;
        }
        // the accumulation reads what the others wrote, so it has its own group
        if name == "accumulate" {
            pass.set_bind_group(0, &acc, &[]);
        } else {
            pass.set_bind_group(0, &world.rays, &[]);
            pass.set_bind_group(1, &world.group, &[]);
            pass.set_bind_group(2, &group, &[offset.offset]);
        }
        if !skip.split(',').any(|s| s == name) {
            pass.set_pipeline(pipe);
            pass.dispatch_workgroups(dims.0, dims.1, 1);
        }
    }
    drop(pass);
    if let Some(c) = timed {
        enc.resolve_query_set(&c.set, 0..2 * STAGES as u32, &c.resolve, 0);
        enc.copy_buffer_to_buffer(&c.resolve, 0, &c.read, 0, 16 * STAGES as u64);
        c.step.store(COPIED, Ordering::Release);
    }
}

/// The screen passes' timer: a frame's two timestamps, on their way back. `step` goes IDLE (time the next frame),
/// COPIED (its times are in a submitted frame), MAPPING, MAPPED, then IDLE again once read.
#[derive(Resource)]
struct Clock {
    set: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    read: wgpu::Buffer,
    period: f64,
    step: Arc<AtomicU8>,
    /// each timed frame's milliseconds a stage, for RAEA_GI_STAGES
    stages: std::sync::Mutex<Vec<[f64; STAGES]>>,
}
/// the passes timed apart, in draw's order
const STAGES: usize = 9;
const STAGE_NAMES: [&str; STAGES] = ["presample", "initial", "spatial", "shade", "probes", "pool", "screen", "reflect", "accumulate"];
const IDLE: u8 = 0;
const COPIED: u8 = 1;
const MAPPING: u8 = 2;
const MAPPED: u8 = 3;

/// a clock where the GPU has timestamps and RAEA_GI_STATS asks for them
fn clock(mut commands: Commands, device: Res<RenderDevice>, queue: Res<bevy::render::renderer::RenderQueue>) {
    if std::env::var_os("RAEA_GI_STATS").is_none() || !device.features().contains(WgpuFeatures::TIMESTAMP_QUERY) {
        return;
    }
    let d = device.wgpu_device();
    let set = d.create_query_set(&wgpu::QuerySetDescriptor { label: Some("raea gi screen timer"), ty: wgpu::QueryType::Timestamp, count: 2 * STAGES as u32 });
    let resolve = d.create_buffer(&wgpu::BufferDescriptor { label: Some("raea gi screen timer resolve"), size: 16 * STAGES as u64, usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false });
    let read = d.create_buffer(&wgpu::BufferDescriptor { label: Some("raea gi screen timer read"), size: 16 * STAGES as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
    commands.insert_resource(Clock { set, resolve, read, period: queue.get_timestamp_period() as f64, step: Arc::new(AtomicU8::new(IDLE)), stages: default() });
}

impl Clock {
    /// Each frame before the passes: map last frame's copy (it has been submitted since), or take its times once mapped.
    fn read(&self) {
        match self.step.load(Ordering::Acquire) {
            COPIED => {
                self.step.store(MAPPING, Ordering::Release);
                let step = self.step.clone();
                self.read.slice(..).map_async(wgpu::MapMode::Read, move |r| step.store(if r.is_ok() { MAPPED } else { IDLE }, Ordering::Release));
            }
            MAPPED => {
                let (ms, each) = {
                    let Ok(view) = self.read.slice(..).get_mapped_range() else { return };
                    let ts = |i: usize| u64::from_le_bytes(view[8 * i..8 * i + 8].try_into().unwrap());
                    let each: [f64; STAGES] = std::array::from_fn(|k| ts(2 * k + 1).saturating_sub(ts(2 * k)) as f64 * self.period / 1e6);
                    (ts(2 * STAGES - 1).saturating_sub(ts(0)) as f64 * self.period / 1e6, each)
                };
                if std::env::var_os("RAEA_GI_STAGES").is_some()
                    && let Ok(mut v) = self.stages.lock()
                {
                    v.push(each);
                    if v.len() % 20 == 0 {
                        let med = |k: usize| {
                            let mut x: Vec<f64> = v.iter().map(|e| e[k]).collect();
                            x.sort_by(f64::total_cmp);
                            x[x.len() / 2]
                        };
                        let line: Vec<String> = (0..STAGES).map(|k| format!("{} {:.2}", STAGE_NAMES[k], med(k))).collect();
                        eprintln!("raealism stages (ms, median of {}): {}", v.len(), line.join(", "));
                    }
                }
                self.read.unmap();
                if ms > 0.0
                    && let Ok(mut v) = raea_sys_rt::gi::SCREEN_MS.lock()
                {
                    v.push(ms);
                }
                self.step.store(IDLE, Ordering::Release);
            }
            _ => {}
        }
    }
}

/// direct.wesl `shade` as Metal's own kernel (shade.metal): its pipeline, its group's layout and its params (the
/// frame's width and height, the emitters' rows, RAEA_GI_TEST). Only on Metal with passthrough shaders, and not under
/// RAEA_GI_NATIVE=0 (the WGSL kernel then runs, as on every other backend).
#[derive(Resource)]
struct Native {
    pipeline: wgpu::ComputePipeline,
    layout: wgpu::BindGroupLayout,
    params: wgpu::Buffer,
}

fn native(mut commands: Commands, device: Res<RenderDevice>, adapter: Res<bevy::render::renderer::RenderAdapterInfo>) {
    let need = WgpuFeatures::PASSTHROUGH_SHADERS | WgpuFeatures::EXPERIMENTAL_RAY_QUERY;
    if adapter.backend != wgpu::Backend::Metal || !device.features().contains(need) || std::env::var("RAEA_GI_NATIVE").as_deref() == Ok("0") {
        return;
    }
    let d = device.wgpu_device();
    let scope = d.push_error_scope(wgpu::ErrorFilter::Validation);
    // SAFETY: shade.metal reads and writes only within the buffers its group binds, each checked against the
    // frame's width and height and the emitters' row count
    let module = unsafe {
        d.create_shader_module_passthrough(wgpu::ShaderModuleDescriptorPassthrough {
            label: Some("raea_gi_shade_metal"),
            entry_points: std::borrow::Cow::Borrowed(&[wgpu::PassthroughShaderEntryPoint { name: std::borrow::Cow::Borrowed("shade"), workgroup_size: (8, 8, 1) }]),
            msl: Some(std::borrow::Cow::Borrowed(include_str!("shade.metal"))),
            ..Default::default()
        })
    };
    let entry = |binding, ty| wgpu::BindGroupLayoutEntry { binding, visibility: wgpu::ShaderStages::COMPUTE, ty, count: None };
    let storage = |read_only| wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only }, has_dynamic_offset: false, min_binding_size: None };
    let layout = d.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("raea_gi_shade_metal"),
        entries: &[
            entry(0, wgpu::BindingType::AccelerationStructure { vertex_return: false }),
            entry(1, storage(true)),
            entry(2, storage(false)),
            entry(3, storage(false)),
            entry(4, wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }),
        ],
    });
    let pipeline_layout = d.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("raea_gi_shade_metal"), bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
    let pipeline = d.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("raea_gi_shade_metal"),
        layout: Some(&pipeline_layout),
        module: &module,
        entry_point: Some("shade"),
        compilation_options: Default::default(),
        cache: None,
    });
    let params = d.create_buffer(&wgpu::BufferDescriptor { label: Some("raea_gi_shade_metal"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    if let Some(e) = bevy::tasks::futures::now_or_never(scope.pop()).flatten() {
        eprintln!("raealism: effect dropped (gi-metal-shade): shade.metal didn't build ({e}); the WGSL kernel shades instead");
        return;
    }
    if std::env::var_os("RAEA_RT_DEBUG").is_some() {
        eprintln!("raealism: direct light shadow rays in Metal (shade.metal)");
    }
    commands.insert_resource(Native { pipeline, layout, params });
}
