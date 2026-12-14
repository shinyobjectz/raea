//! raea GI's world cache's update each frame (RAEA_GI=1, or a `<Camera3d traced>`; docs/realism.feature LT3): the
//! cache's passes (cache.rs) with gi.wesl's tracing functions, lit by the active camera's sky, the sun and the point
//! and spot lights (`Light`). raea-sys-gi's screen probes then read it. The world probe grid that once lit Bevy's
//! irradiance volume from here (RAEA_GI_SHOW=volume, its first form) is gone (12-13): the screen probes stood in for it,
//! so it was never traced.
//! RAEA_GI_STATS=FILE: the timed frames' GPU milliseconds, the cache's and the screen's, and the cache's live cells,
//! written there once a second.

use std::sync::atomic::Ordering;

use bevy::render::diagnostic::{DiagnosticsRecorder, RecordDiagnostics};
use bevy::{
    camera::Camera3d,
    image::Image,
    light::EnvironmentMapLight,
    prelude::*,
    render::{
        extract_resource::{ExtractResource, ExtractResourcePlugin},
        render_asset::RenderAssets,
        render_resource::{
            binding_types::{acceleration_structure, sampler, storage_buffer_read_only_sized, texture_cube, uniform_buffer},
            *,
        },
        renderer::{RenderDevice, RenderQueue},
        texture::{FallbackImage, GpuImage},
        Render, RenderApp, RenderStartup, RenderSystems,
    },
};

use crate::timer::Timer;

/// raea-sys-gi's screen passes' GPU milliseconds (the screen probes, their filter and the screen), each timed frame's,
/// reported beside the cache's (`report`)
pub static SCREEN_MS: std::sync::Mutex<Vec<f64>> = std::sync::Mutex::new(Vec::new());

/// Whether raea GI's world cache runs: RAEA_GI=1 (on every 3D camera, `every`), or a composition with a
/// `<Camera3d traced>` (`ask`, before raea's plugins install: raea-sys-post's `ask_traced`)
pub fn on() -> bool {
    every() || ASKED.load(std::sync::atomic::Ordering::Relaxed)
}
pub fn every() -> bool {
    switch("RAEA_GI", "1")
}
static ASKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub fn ask() {
    ASKED.store(true, std::sync::atomic::Ordering::Relaxed);
}

/// A camera that asked for the traced preset (`<Camera3d traced>`, raea-sys-post camera.rs): raea-sys-gi's screen, fog's light
#[derive(Component, Clone, Copy, Default, bevy::render::extract_component::ExtractComponent)]
#[extract_app(RenderApp)]
pub struct Traced;

/// Whether the environment variable `name` is set to `value` (raea GI's switches)
pub fn switch(name: &str, value: &str) -> bool {
    std::env::var(name).is_ok_and(|v| v == value)
}

/// Whether a render's next drawn frame takes WARM_UPDATES more updates first, so the world cache starts the shot
/// learned: set at load and on a cut (raea-runtime-render-raytrace's `cut`). Cold, the trailer room's desk top darkened over
/// its first 40-90 held frames as the cells learned their openness (counted as boiling, worst square 7.8%).
#[derive(Resource)]
pub struct Warm(pub bool);
const WARM_UPDATES: usize = 64;

/// The updates this draw takes to warm the world cache: WARM_UPDATES once after a load or a cut, else 0
pub fn take_warm(world: &mut World) -> usize {
    match world.get_resource_mut::<Warm>() {
        Some(mut w) if w.0 => {
            w.0 = false;
            WARM_UPDATES
        }
        _ => 0,
    }
}

/// A project frame pass needs the ray scene, even when no camera asks for GI.
#[derive(Resource)]
pub struct ScenePass;

/// This frame's geometry and environment at group zero, shared by project passes and the GI update.
#[derive(Resource)]
pub struct RayGroup(pub BindGroup);

pub fn install(app: &mut App) {
    let lit = on();
    if !lit && !app.world().contains_resource::<ScenePass>() {
        return;
    }
    if lit {
        app.insert_resource(Warm(true));
        bevy::asset::embedded_asset!(app, "compact.wesl");
    }
    bevy::shader::load_shader_library!(app, "cache.wesl");
    // a library too: raea-sys-gi's screen probes trace with its functions (first_hit, irradiance_at, sky_radiance)
    bevy::shader::load_shader_library!(app, "gi.wesl");
    crate::install(app);
    app.add_plugins((ExtractResourcePlugin::<Light>::default(), bevy::render::extract_component::ExtractComponentPlugin::<Traced>::default()))
        .add_systems(PostUpdate, follow.after(bevy::transform::TransformSystems::Propagate));
    let Some(render) = app.get_sub_app_mut(RenderApp) else { return };
    render.add_systems(RenderStartup, init_rays)
        .add_systems(Render, bind_rays.in_set(RenderSystems::PrepareBindGroups).in_set(CacheUpdate));
    if lit {
        render.init_resource::<State>().add_systems(RenderStartup, init.after(init_rays))
            .add_systems(Render, update.in_set(RenderSystems::PrepareBindGroups).in_set(CacheUpdate).after(bind_rays));
    }
}

/// What the cache is lit from this frame, and where the camera is (its cells are smallest there): none until an active
/// camera is seen, so the cache neither learns nor holds a baked file (its light checked against this) before the
/// scene's light exists (B106)
#[derive(Resource, Clone, ExtractResource)]
#[extract_app(bevy::render::RenderApp)]
struct Light {
    /// the camera, where the cache's cells are smallest
    eye: Vec3,
    /// the camera's environment: its specular and diffuse cubemaps, intensity, and the turn into their frame
    sky: Option<(AssetId<Image>, AssetId<Image>, f32, Quat)>,
    /// which sky (`follow`'s `name`)
    sky_name: u32,
    /// toward the sun, and 1 when a sky is bound
    sun: Vec4,
    /// the sun's illuminance times its linear colour (lux)
    sun_light: Vec3,
    /// the point and spot lights, as gi.wesl's `lamp_ray` samples them (`Lamp`)
    lamps: Vec<crate::lamps::Lamp>,
}

/// the active 3D camera's place and sky, the sun and the lamps
fn follow(
    cams: Query<(&Camera, &GlobalTransform, Option<&EnvironmentMapLight>), With<Camera3d>>,
    lights: Query<(&DirectionalLight, &GlobalTransform)>,
    points: Query<(&PointLight, &GlobalTransform, &InheritedVisibility)>,
    spots: Query<(&SpotLight, &GlobalTransform, &InheritedVisibility)>,
    grid: Option<ResMut<Light>>,
    assets: Res<AssetServer>,
    mut commands: Commands,
) {
    let Some((_, cam, env)) = cams.iter().find(|(c, _, _)| c.is_active) else { return };
    let sky = env.map(|e| (e.specular_map.id(), e.diffuse_map.id(), e.intensity, e.rotation.inverse()));
    let (dir, light) = lights
        .iter()
        .find(|(l, _)| l.shadow_maps_enabled)
        .or_else(|| lights.iter().next())
        .map(|(l, t)| (t.back().as_vec3(), Vec3::from_slice(&l.color.to_linear().to_f32_array()[..3]) * l.illuminance))
        .unwrap_or((Vec3::Y, Vec3::ZERO));
    let sun = dir.extend(if sky.is_some() { 1.0 } else { 0.0 });
    let lamps = crate::lamps::gather(&points, &spots);
    // which sky, the same in every run: its specular map's asset path (its id where it has no path), hashed
    let name = |sky: Option<(AssetId<Image>, AssetId<Image>, f32, Quat)>| sky.map_or(0, |(s, ..)| {
        let k = assets.get_path(s).map_or_else(|| format!("{s:?}"), |p| p.to_string());
        std::hash::BuildHasher::hash_one(&std::hash::BuildHasherDefault::<std::collections::hash_map::DefaultHasher>::default(), k) as u32
    });
    let Some(mut grid) = grid else {
        commands.insert_resource(Light { eye: cam.translation(), sky, sky_name: name(sky), sun, sun_light: light, lamps });
        return;
    };
    if grid.eye != cam.translation() {
        grid.eye = cam.translation();
    }
    if grid.sky != sky {
        grid.sky_name = name(sky);
        grid.sky = sky;
    }
    grid.lamps = lamps;
    if grid.sun != sun || grid.sun_light != light {
        grid.sun = sun;
        grid.sun_light = light;
    }
}

#[derive(ShaderType, Clone, Copy)]
struct Params {
    sun_dir: Vec4,
    sun: Vec4,
    sky_turn: Vec4,
    /// the lamps `learn` samples from (x)
    lamps: UVec4,
}

#[derive(Resource)]
struct RayLayout {
    layout: BindGroupLayoutDescriptor,
    sampler: Sampler,
    /// binding 10's stand-in when the hardware traces
    no_meshes: Buffer,
}

#[derive(Resource)]
struct Pipeline {
    /// the timed pass after the cache's (gi.wesl `mark`)
    mark: CachedComputePipelineId,
    cache_layout: BindGroupLayoutDescriptor,
    cache: crate::cache::Passes,
}

/// gi.wesl's group 0: its parameters, the TLAS (raea's own upper tree when `soft`, bvh.rs), the sky, the records, the
/// lamps, and raea's own meshes' trees (bound to a stand-in when the hardware traces); 5 to 7 are the world probe
/// grid's, gone. Passes outside raea-sys-rt that trace with gi.wesl's functions bind
/// WorldCache::rays here.
pub fn layout(soft: bool) -> BindGroupLayoutDescriptor {
    let rays = if soft { storage_buffer_read_only_sized(false, None) } else { acceleration_structure() };
    BindGroupLayoutDescriptor::new(
        "raea_gi_layout",
        // a frame pass traces with it too (raea-sys-framepass SceneGroups)
        &BindGroupLayoutEntries::with_indices(
            ShaderStages::COMPUTE | ShaderStages::FRAGMENT,
            (
                (0, uniform_buffer::<Params>(false)),
                (1, rays),
                (2, texture_cube(TextureSampleType::Float { filterable: true })),
                (3, texture_cube(TextureSampleType::Float { filterable: true })),
                (4, sampler(SamplerBindingType::Filtering)),
                // each instance's record (records.rs)
                (8, storage_buffer_read_only_sized(false, None)),
                // the point and spot lights (Lamp)
                (9, storage_buffer_read_only_sized(false, None)),
                // raea's own meshes' trees (trace.wesl `meshes`)
                (10, storage_buffer_read_only_sized(false, None)),
            ),
        ),
    )
}

fn init_rays(mut commands: Commands, device: Res<RenderDevice>) {
    let layout = layout(crate::bvh::soft(&device));
    let sampler = device.create_sampler(&SamplerDescriptor { label: Some("raea gi sky"), mag_filter: FilterMode::Linear, min_filter: FilterMode::Linear, ..default() });
    let no_meshes = device.create_buffer(&BufferDescriptor { label: Some("raea gi no meshes"), size: 16, usage: BufferUsages::STORAGE, mapped_at_creation: false });
    commands.insert_resource(RayLayout { layout, sampler, no_meshes });
}

fn init(mut commands: Commands, assets: Res<AssetServer>, cache: Res<PipelineCache>, device: Res<RenderDevice>, rays: Res<RayLayout>) {
    let defs = crate::bvh::defs(&device);
    let shader = assets.load("embedded://raea_sys_rt/gi.wesl");
    let cache_layout = crate::cache::layout();
    let layouts = vec![rays.layout.clone(), cache_layout.clone()];
    let mark = crate::cache::pipeline(&cache, "raea_gi", &layouts, &shader, "mark", defs.clone());
    let passes = crate::cache::queue(&cache, &assets, &layouts, &defs);
    commands.insert_resource(Pipeline { mark, cache_layout, cache: passes });
}

/// The cache between frames: its buffers, the frame, its light, its timer.
#[derive(Resource, Default)]
struct State {
    cache: Option<crate::cache::Buffers>,
    frame: u32,
    key: Option<[u32; 9]>,
    /// the cache's start, the marker pass's start and end; the read-back also takes the cache's live cells
    timer: Option<Timer<()>>,
    /// each timed frame's GPU milliseconds, the cache's, and its live cells
    seen: Vec<(f64, u32)>,
    written: Option<std::time::Instant>,
    /// the baked preset's state (bake.rs: a <shot>.radiance held, RAEA_GI_RADIANCE, or the bake saved, RAEA_GI_BAKE)
    bake: crate::bake::Done,
}

/// what the cache is lit from: the sun and the sky; any change starts every mean again. (The last word was the world
/// probe grid's size, 32x16x32, kept so a saved <shot>.radiance still matches.)
fn key(g: &Light) -> [u32; 9] {
    let i = g.sky.map_or(0.0, |(_, _, i, _)| i);
    let f = |v: f32| v.to_bits();
    [f(g.sun.x), f(g.sun.y), f(g.sun.z), f(g.sun_light.x), f(g.sun_light.y), f(g.sun_light.z), g.sky_name, f(i), 32 ^ (16 << 10) ^ (32 << 20)]
}

/// The cache's frame (its update and `WorldCache`), for passes outside raea-sys-rt to run after
#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub struct CacheUpdate;

/// This frame's world cache for passes outside raea-sys-rt (raea-sys-gi's screen pass, after this frame's update): its
/// group 1 (cache::layout), gi.wesl's group 0 to trace with (`layout`), and the sun its cells were lit by, toward it
/// and its light (lux)
#[derive(Resource, Clone)]
pub struct WorldCache {
    pub group: BindGroup,
    pub rays: BindGroup,
    pub sun_dir: Vec3,
    pub sun_light: Vec3,
}

#[allow(clippy::too_many_arguments)]
fn bind_rays(
    mut commands: Commands,
    grid: Option<Res<Light>>,
    scene: Option<Res<crate::Scene>>,
    bvh: Option<Res<crate::bvh::Bvh>>,
    records: Option<Res<crate::Records>>,
    images: Res<RenderAssets<GpuImage>>,
    fallback: Res<FallbackImage>,
    p: Res<RayLayout>,
    cache: Res<PipelineCache>,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
) {
    commands.remove_resource::<RayGroup>();
    let (Some(grid), Some(records)) = (grid, records) else { return };
    let rays = match (crate::bvh::soft(&device), bvh.as_deref(), scene.as_deref()) {
        (true, Some(b), _) => Some((b.top.as_entire_binding(), b.meshes.as_entire_binding())),
        (false, _, Some(s)) => Some((s.0.as_binding(), p.no_meshes.as_entire_binding())),
        _ => None,
    };
    let Some((rays, meshes)) = rays else {
        return;
    };
    let (sky, sky_diffuse) = match grid.sky {
        Some((s, d, _, _)) => match (images.get(s), images.get(d)) {
            (Some(s), Some(d)) => (&s.texture_view, &d.texture_view),
            _ => return,
        },
        None => (&fallback.cube.texture_view, &fallback.cube.texture_view),
    };
    let (turn, intensity) = grid.sky.map(|(_, _, i, q)| (Vec4::from(q), i)).unwrap_or((Vec4::W, 0.0));
    let params = Params {
        sun_dir: grid.sun,
        sun: grid.sun_light.extend(intensity),
        sky_turn: turn,
        lamps: UVec4::new(grid.lamps.len() as u32, 0, 0, 0),
    };
    // at least one, as a storage buffer can't be empty; `lamps.x` says how many are real
    let mut lamps = StorageBuffer::from(if grid.lamps.is_empty() { vec![crate::lamps::Lamp::default()] } else { grid.lamps.clone() });
    lamps.write_buffer(&device, &queue);
    let mut uniform = UniformBuffer::from(params);
    uniform.write_buffer(&device, &queue);
    let group = device.create_bind_group(
        "raea_gi",
        &cache.get_bind_group_layout(&p.layout),
        &BindGroupEntries::with_indices(((0, uniform.binding().unwrap()), (1, rays), (2, sky), (3, sky_diffuse), (4, &p.sampler), (8, records.0.as_entire_binding()), (9, lamps.binding().unwrap()), (10, meshes))),
    );
    commands.insert_resource(RayGroup(group));
}

#[allow(clippy::too_many_arguments)]
fn update(
    mut commands: Commands,
    grid: Option<Res<Light>>,
    rays: Option<Res<RayGroup>>,
    p: Res<Pipeline>,
    cache: Res<PipelineCache>,
    device: Res<RenderDevice>,
    queue: Res<RenderQueue>,
    mut state: ResMut<State>,
    rec: Option<Res<DiagnosticsRecorder>>,
) {
    let (Some(grid), Some(rays)) = (grid, rays) else { return };
    let group = &rays.0;
    let state = &mut *state;
    let Some(mark) = cache.get_compute_pipeline(p.mark) else {
        crate::debug_once("cache update skipped: the marker pipeline not ready");
        return;
    };
    let Some(passes) = p.cache.0.iter().map(|id| cache.get_compute_pipeline(*id)).collect::<Option<Vec<_>>>() else {
        crate::debug_once("cache update skipped: a cache pass's pipeline not ready");
        return;
    };
    let Ok(passes) = <[&ComputePipeline; crate::cache::PASSES]>::try_from(passes) else { return };
    collect(state);
    let k = key(&grid);
    let fresh = state.key != Some(k);
    if fresh {
        crate::debug_once(&format!("cache fresh at update {}: {k:?}", state.frame));
    }
    crate::debug_once("cache update ran");
    state.key = Some(k);
    state.frame = state.frame.wrapping_add(1);
    let mut upkeep = UniformBuffer::from(crate::cache::Upkeep::new(grid.eye, state.frame, fresh));
    upkeep.write_buffer(&device, &queue);
    let cells = state.cache.get_or_insert_with(|| crate::cache::buffers(&device));
    state.bake.hold(&queue, cells, &k);
    let cache_group = crate::cache::bind(&device, &cache.get_bind_group_layout(&p.cache_layout), cells, upkeep.binding().unwrap());
    if state.timer.is_none() && device.features().contains(WgpuFeatures::TIMESTAMP_QUERY) {
        state.timer = Some(Timer::new(&device, &queue, "raea gi timer", 4, 48));
    }
    commands.insert_resource(WorldCache { group: cache_group.clone(), rays: group.clone(), sun_dir: grid.sun.truncate(), sun_light: grid.sun_light });
    // a steady frame is timed when the last one's times are in
    let timed = !fresh && state.timer.as_ref().is_some_and(|t| t.pending.is_none());
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea gi") });
    let cells = state.cache.as_ref().unwrap();
    let wave_group = crate::cache::bind_wave(&device, &cache.get_bind_group_layout(&crate::cache::wave_layout()), cells);
    // the cache in the run's pass timings (RAEA_STATS=bevy_passes), each pass its own: raea/cache/raea/pass/cache_*
    let span = rec.as_deref().map(|r| r.time_span(&mut enc, "raea/cache"));
    crate::cache::run(&mut enc, &passes, [group, &cache_group, &wave_group], cells, state.timer.as_ref().filter(|_| timed).map(|t| (&t.set, 0)), rec.as_deref());
    // the timed marker after the cache's last pass (gi.wesl `mark`)
    {
        let writes = state.timer.as_ref().filter(|_| timed).map(|t| t.writes(2));
        let mut pass = enc.begin_compute_pass(&ComputePassDescriptor { label: Some("raea_gi"), timestamp_writes: writes });
        pass.set_bind_group(0, group, &[]);
        pass.set_bind_group(1, &cache_group, &[]);
        pass.set_pipeline(mark);
        pass.dispatch_workgroups(1, 1, 1);
    }
    if let Some(s) = span {
        s.end(&mut enc);
    }
    if let Some(t) = state.timer.as_ref().filter(|_| timed) {
        t.resolve_into(&mut enc);
        enc.copy_buffer_to_buffer(&cells.all[crate::cache::COUNT], 0, &t.read, 32, 4);
    }
    queue.submit([enc.finish()]);
    if let Some(t) = state.timer.as_mut().filter(|_| timed) {
        t.send(());
    }
    state.bake.bake(&device, &queue, state.cache.as_ref().unwrap(), state.frame, &k);
    report(state);
}

/// the last timed frame's GPU milliseconds, once its readback is done: the cache runs to the end of the marker pass
/// after it (its own end time reads 0 on the Mac)
fn collect(state: &mut State) {
    let Some(t) = state.timer.as_mut() else { return };
    let Some(((cache_ms, cells), ())) = t.take(|ms, view| (ms(0, 3), u32::from_le_bytes(view[32..36].try_into().unwrap()))) else {
        return;
    };
    if cache_ms > 0.0 {
        state.seen.push((cache_ms, cells));
    }
}

/// once a second: the timed frames so far, to RAEA_GI_STATS's file
fn report(state: &mut State) {
    let Some(path) = std::env::var_os("RAEA_GI_STATS") else { return };
    if state.written.is_some_and(|t| t.elapsed().as_secs_f64() < 1.0) || state.seen.is_empty() {
        return;
    }
    state.written = Some(std::time::Instant::now());
    // each column sorted on its own: the cache's ms, the live cells
    let col = |f: &dyn Fn(&(f64, u32)) -> f64| {
        let mut v: Vec<f64> = state.seen.iter().map(f).collect();
        v.sort_by(f64::total_cmp);
        v
    };
    let (all, live) = (col(&|s| s.0), col(&|s| s.1 as f64));
    let at = |v: &[f64], q: f64| v[((v.len() - 1) as f64 * q).round() as usize];
    let mut screen = SCREEN_MS.lock().map(|v| v.clone()).unwrap_or_default();
    screen.sort_by(f64::total_cmp);
    let screen_at = |q: f64| if screen.is_empty() { 0.0 } else { at(&screen, q) };
    // the ray scene's CPU milliseconds a call: the instance list, the TLAS, a BLAS batch (lib.rs CPU_US)
    let cpu = |k: usize| {
        let (us, n) = (crate::CPU_US[2 * k].load(Ordering::Relaxed), crate::CPU_US[2 * k + 1].load(Ordering::Relaxed));
        format!("{:.3}", us as f64 / n.max(1) as f64 / 1000.0)
    };
    let text = format!(
        "{{\"screen_ms_p50\":{:.3},\"screen_ms_p90\":{:.3},\"frames\":{},\"gpu_ms_p50\":{:.3},\"gpu_ms_p90\":{:.3},\"gpu_ms_max\":{:.3},\"cache_cells_p50\":{},\"cache_cells_max\":{},\"cpu_ms_gather\":{},\"cpu_ms_tlas\":{},\"cpu_ms_blas_batch\":{},\"blas_batches\":{},\"tlas_builds\":{},\"tlas_instances\":{}}}\n",
        screen_at(0.5),
        screen_at(0.9),
        all.len(),
        at(&all, 0.5),
        at(&all, 0.9),
        at(&all, 1.0),
        at(&live, 0.5),
        at(&live, 1.0),
        cpu(0),
        cpu(1),
        cpu(2),
        crate::CPU_US[5].load(Ordering::Relaxed),
        crate::TLAS_BUILT[0].load(Ordering::Relaxed),
        crate::TLAS_BUILT[1].load(Ordering::Relaxed)
    );
    let _ = std::fs::write(path, text);
}
