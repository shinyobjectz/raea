//! A shader over the frame, written in TypeScript (docs/shaders.feature SH6): <FramePass wesl|wgsl uniforms textures
//! at prepass> in a <Canvas3D>, more than one in order. Written the way Bevy 0.20's FullscreenMaterial is (its
//! FullscreenShader vertex state, a ViewTarget post_process_write, ordered in Core3d by Core3dSystems), but one generic
//! pass whose pipeline is specialized per shader, as ShaderMaterial's is: the source's module is hashed into a uuid.
//!
//! The source defines `fn shade(in: FullscreenVertexOutput) -> vec4<f32>` (or its own @fragment), and reads
//!   frame(uv)      the frame as drawn so far
//!   u_NAME()       a uniform, tex_NAME / samp_NAME a texture (as ShaderMesh has them; render:NAME included)
//!   depth(uv)      with `prepass`: the distance from the camera in metres (a perspective camera's; nothing drawn is
//!                  1e30)
//!   normal(uv)     with `prepass`: the surface's world-space normal
//! `at`: "after-main" (the lit HDR frame straight after the main pass, before TAA, motion blur and bloom: a project's
//! own lighting, fog or GI composite), "before-tonemap" (the HDR frame, after bloom) or "after-tonemap" (the display
//! colours; the default). Renderer plan step 2 (G1): the slots a project's pass takes beside raea's built-ins.
//!
//! `in.uv` spans the camera's Viewport, not its target: the Engine's target is w x (h + 1), a tag row under the frame,
//! and Bevy's frame textures are the target's size, so a pass drawn over the whole texture saw uv 0..1 over h + 1 rows
//! (a pattern by uv drifting a row by the frame's foot, R3F25). The pass draws in the Viewport, and frame(), depth()
//! and normal() map its uv back onto the texture.
//!
//! A pass may write its own texture in place of the frame, `out: {name, scale, format}` (renderer step 2, G-b), which
//! a later pass reads among its textures as `{pass: NAME}` (tex_NAME / samp_NAME): an AO term at half size, a blur's
//! two halves, a bloom chain. Its uv spans the camera's Viewport as the frame's does, so a target is read at the same
//! uv the pass that reads it is drawn at.
//!
//! Plugin install: follow (PostUpdate) reads FrameRows and writes each camera's FramePasses, which the render world
//! draws after Core3dSystems::MainPass (after-main), or in Core3dSystems::PostProcess before or after tonemapping. No messages, no public SystemSets.

use std::collections::HashMap;

use bevy::render::diagnostic::RecordDiagnostics;
use bevy::core_pipeline::{prepass::ViewPrepassTextures, schedule::Core3d, tonemapping::tonemapping, Core3dSystems, FullscreenShader};
use bevy::prelude::*;
use bevy::render::{
    extract_component::{ExtractComponent, ExtractComponentPlugin},
    render_asset::RenderAssets,
    render_resource::{
        binding_types::{sampler, texture_2d, texture_2d_array, texture_depth_2d, uniform_buffer_sized},
        *,
    },
    renderer::{RenderContext, RenderDevice, ViewQuery},
    texture::{CachedTexture, FallbackImage, GpuImage, TextureCache},
    camera::ExtractedCamera,
    view::{ExtractedView, ViewTarget},
    Render, RenderApp, RenderStartup, RenderSystems,
};
use raea_sys_material::shader_material::{uniform, SLOTS, TEXTURES};
use raea_sys_shader::{accessors, defines, register, Inputs};
use serde_json::Value;

pub mod written;

/// Where in the frame a pass runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum At {
    AfterMain,
    BeforeTonemap,
    AfterTonemap,
}

/// One pass, built.
#[derive(Clone, Debug)]
pub struct Pass {
    /// its name in the run's pass timings (raea/pass/NAME): the <FramePass name>, else its slot and place there
    pub name: String,
    pub shader: u128,
    pub at: At,
    pub prepass: bool,
    pub slots: [Vec4; SLOTS],
    pub textures: Vec<Handle<Image>>,
    /// the one texture array (docs/shaders.feature SH9)
    pub array: Option<Handle<Image>>,
    /// a pass as written (a <FramePass file>): its own bindings (written.rs)
    pub written: Option<written::Written>,
    /// an inline pass's uniforms, followed frame by frame (`follow`)
    pub inline: Option<Inline>,
    /// the texture it writes in place of the frame
    pub out: Option<Out>,
    /// the targets of earlier passes it reads, in the texture slots after its own images
    pub reads: Vec<String>,
}

/// A pass's own texture (renderer step 2, G-b): drawn at the camera's Viewport size times `scale`, in `format`, each
/// frame anew.
#[derive(Clone, Debug, PartialEq)]
pub struct Out {
    pub name: String,
    pub scale: f32,
    pub format: TextureFormat,
}

impl Out {
    fn read(v: &Value) -> Result<Out, String> {
        let o = v.as_object().ok_or_else(|| format!("a frame pass's out is {{name, scale, format}}, got {v}"))?;
        let name = o.get("name").and_then(Value::as_str).filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).ok_or_else(|| format!("a frame pass's out names its texture in letters, digits and _, got {v}"))?;
        let scale = match o.get("scale") {
            None => 1.0,
            Some(x) => x.as_f64().filter(|s| *s > 0.0 && *s <= 4.0).ok_or_else(|| format!("a frame pass's out scale is a number over 0 and at most 4, got {x}"))? as f32,
        };
        let format = match o.get("format").and_then(Value::as_str).unwrap_or("rgba16float") {
            "rgba16float" => TextureFormat::Rgba16Float,
            "rg16float" => TextureFormat::Rg16Float,
            "r16float" => TextureFormat::R16Float,
            "rgba8unorm" => TextureFormat::Rgba8Unorm,
            f => return Err(format!("a frame pass's out format is \"rgba16float\", \"rg16float\", \"r16float\" or \"rgba8unorm\", got {f:?}")),
        };
        Ok(Out { name: name.to_string(), scale, format })
    }
}

/// Each view's pass targets this frame, by name (`prepare_targets`)
#[derive(Component)]
pub struct PassTargets(HashMap<String, CachedTexture>);

/// An inline pass's row and its uniforms' names and types in slot order: `follow` puts each frame's values in its
/// slots, as a pass as written's are (until 11-11 an inline pass kept its first frame's uniforms for a whole render:
/// a camera's matrices or a time handed in stood still).
#[derive(Clone, Debug, Default)]
pub struct Inline {
    pub id: String,
    pub names: Vec<(String, &'static str)>,
    last: String,
}

impl Inline {
    pub fn new(names: Vec<(String, &'static str)>) -> Inline {
        Inline { id: String::new(), names, last: String::new() }
    }

    /// This frame's uniforms (JSON, {NAME: value}) into `slots` when they've changed; whether they had. A uniform the
    /// frame leaves out keeps its value; one whose type changes is refused, the module being built for the first
    /// frame's.
    pub fn follow(&mut self, uniforms: &str, slots: &mut [Vec4; SLOTS]) -> Result<bool, String> {
        if uniforms == self.last {
            return Ok(false);
        }
        let v: Value = serde_json::from_str(uniforms).map_err(|e| format!("its uniforms: {e}"))?;
        let o = v.as_object().ok_or_else(|| format!("its uniforms are {{name: value}}, got {v}"))?;
        for (i, (name, ty)) in self.names.iter().enumerate() {
            let Some(x) = o.get(name) else { continue };
            let u = uniform(name, x)?;
            if u.ty != *ty {
                return Err(format!("uniform {name} is a {ty} (its first frame's), got a {}", u.ty));
            }
            slots[i] = u.value;
        }
        self.last = uniforms.to_string();
        Ok(true)
    }
}

/// The camera's passes, in order.
#[derive(Component, Clone, Debug, Default, ExtractComponent)]
#[extract_app(bevy::render::RenderApp)]
pub struct FramePasses(pub Vec<Pass>);

/// The module a pass's source is compiled as, in WESL: its bindings and accessors, the source, and the entry point
/// unless it has its own. Bindings: 0 the frame, 1 its sampler, 2 the uniforms (the camera's near plane, the
/// Viewport's place in the texture, then the slots), 3 + 2i a texture and 4 + 2i its sampler, 11 the texture array and
/// 12 its sampler, 13 the depth and 14 the normals with a prepass.
pub fn module(source: &str, uniforms: &[(String, &'static str)], textures: &[String], array: Option<&str>, prepass: bool) -> String {
    let mut m = String::from(
        "import bevy_core_pipeline::fullscreen_vertex_shader::FullscreenVertexOutput;\n\n\
         @group(0) @binding(0) var raea_frame: texture_2d<f32>;\n\
         @group(0) @binding(1) var raea_frame_sampler: sampler;\n\
         struct RaeaPass { near: vec4<f32>, view: vec4<f32>, s: array<vec4<f32>, 16> };\n\
         @group(0) @binding(2) var<uniform> raea_pass: RaeaPass;\n\
         // a uv over the camera's Viewport as one over the frame's texture (view: its size, then its corner, over the texture's)\n\
         fn raea_view_uv(uv: vec2<f32>) -> vec2<f32> { return raea_pass.view.zw + uv * raea_pass.view.xy; }\n\
         // read past its edge, the frame's edge pixel (as a clamped texture is), never the row under the Viewport\n\
         fn frame(uv: vec2<f32>) -> vec4<f32> {\n\
         \x20   let h = 0.5 / (vec2<f32>(textureDimensions(raea_frame)) * raea_pass.view.xy);\n\
         \x20   return textureSampleLevel(raea_frame, raea_frame_sampler, raea_view_uv(clamp(uv, h, 1.0 - h)), 0.0);\n\
         }\n",
    );
    for (i, t) in textures.iter().enumerate() {
        m += &format!("@group(0) @binding({}) var tex_{t}: texture_2d<f32>;\n@group(0) @binding({}) var samp_{t}: sampler;\n", 3 + i * 2, 4 + i * 2);
    }
    if let Some(a) = array {
        m += &format!("@group(0) @binding(11) var tex_{a}: texture_2d_array<f32>;\n@group(0) @binding(12) var samp_{a}: sampler;\n");
    }
    if prepass {
        m += "@group(0) @binding(13) var raea_depth: texture_depth_2d;\n\
              @group(0) @binding(14) var raea_normal: texture_2d<f32>;\n\
              // the main pass may have drawn the view smaller, in its Viewport's corner (a render scale), and wider (overscan):\n\
              // near.yz is the part of the Viewport the frame's own view takes, near.w how much wider a side it drew\n\
              fn raea_texel(uv: vec2<f32>, size: vec2<u32>) -> vec2<i32> { return clamp(vec2<i32>((raea_pass.view.zw + (clamp(uv, vec2<f32>(0.0), vec2<f32>(0.99999)) + raea_pass.near.w) * raea_pass.near.yz * raea_pass.view.xy) * vec2<f32>(size)), vec2<i32>(0), vec2<i32>(size) - vec2<i32>(1)); }\n\
              // reverse-Z: the depth is near / distance, 0 where nothing was drawn\n\
              fn depth(uv: vec2<f32>) -> f32 {\n\
              \x20   let d = textureLoad(raea_depth, raea_texel(uv, textureDimensions(raea_depth)), 0);\n\
              \x20   if d <= 0.0 { return 1e30; }\n\
              \x20   return raea_pass.near.x / d;\n\
              }\n\
              fn normal(uv: vec2<f32>) -> vec3<f32> { return normalize(textureLoad(raea_normal, raea_texel(uv, textureDimensions(raea_normal)), 0).xyz * 2.0 - 1.0); }\n";
    }
    m += &accessors(uniforms, "raea_pass");
    m += "\n";
    m += source;
    if !source.contains("@fragment") {
        m += "\n\n@fragment\nfn raea_frame_pass(in: FullscreenVertexOutput) -> @location(0) vec4<f32> { return shade(in); }\n";
    }
    m
}

/// A pass from a <FramePass>'s spec, {wesl | wgsl, uniforms, textures, at, prepass}, its module added to
/// Assets<Shader> under the uuid of its hash. `image` resolves a texture as raea_sys_material::sampler's `texture` does.
pub fn build(world: &mut World, v: &Value, mut image: impl FnMut(&mut World, &Value) -> Result<Handle<Image>, String>) -> Result<Pass, String> {
    let o = v.as_object().ok_or_else(|| format!("a frame pass is {{wesl, uniforms, textures, at, prepass}}, got {v}"))?;
    // its <FramePass name>, empty when it has none (`put` names it by its slot and place)
    let name = o.get("name").and_then(Value::as_str).unwrap_or_default().to_string();
    let at = match o.get("at").and_then(Value::as_str) {
        None | Some("after-tonemap") => At::AfterTonemap,
        Some("before-tonemap") => At::BeforeTonemap,
        Some("after-main") => At::AfterMain,
        Some(a) => return Err(format!("a frame pass's `at` is \"after-main\", \"before-tonemap\" or \"after-tonemap\", got {a:?}")),
    };
    if o.contains_key("file") {
        if o.contains_key("out") {
            return Err("a frame pass from a file writes the frame: out is an inline pass's (wesl or wgsl)".into());
        }
        let (shader, w) = written::build(world, o, &mut image)?;
        return Ok(Pass { name, shader, at, prepass: false, slots: [Vec4::ZERO; SLOTS], textures: vec![], array: None, written: Some(w), inline: None, out: None, reads: vec![] });
    }
    let out = o.get("out").filter(|v| !v.is_null()).map(Out::read).transpose()?;
    // its textures that are earlier passes' targets ({pass: NAME}) apart from its images
    let mut own = o.clone();
    let mut reads = Vec::new();
    if let Some(Value::Object(t)) = own.get_mut("textures") {
        t.retain(|k, v| match v.as_object().and_then(|x| x.get("pass")).and_then(Value::as_str) {
            Some(n) => {
                reads.push((k.clone(), n.to_string()));
                false
            }
            None => true,
        });
    }
    let ins = Inputs::read(world, &own, "a frame pass", &mut image)?;
    if ins.textures.len() + reads.len() > TEXTURES {
        return Err(format!("a frame pass reads at most {TEXTURES} textures, its images and earlier passes' together, got {}", ins.textures.len() + reads.len()));
    }
    if !(ins.src.contains("@fragment") || defines(&ins.src, "shade")) {
        return Err("a frame pass defines fn shade(in: FullscreenVertexOutput) -> vec4<f32>, or its own @fragment".into());
    }
    let prepass = match o.get("prepass") {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::Bool(true)) => true,
        Some(Value::Object(p)) => p.values().any(|x| x.as_bool() == Some(true)),
        Some(p) => return Err(format!("a frame pass's prepass is {{depth, normal}} or true, got {p}")),
    };
    let (names, mut tnames) = ins.names();
    tnames.extend(reads.iter().map(|r| r.0.clone()));
    let shader = register(world, module(&ins.src, &names, &tnames, ins.array.as_ref().map(|a| a.0.as_str()), prepass), &ins.defs, "raea frame pass", "raea_sys_framepass");
    let inline = Some(Inline::new(names));
    let reads = reads.into_iter().map(|r| r.1).collect();
    Ok(Pass { name, shader, at, prepass, slots: ins.slots(), textures: ins.textures.into_iter().map(|t| t.1).collect(), array: ins.array.map(|a| a.1), written: None, inline, out, reads })
}

/// The passes onto a camera: with a prepass, its depth and normal prepasses on and its multisampling off (a
/// multisampled prepass texture is another binding type).
pub fn put(world: &mut World, cam: Entity, mut passes: Vec<Pass>) -> Result<(), String> {
    check_targets(&passes)?;
    // each timed as its own pass (renderer step 2): one with no name is its slot's and its place among that slot's
    let mut seen: std::collections::HashMap<At, usize> = std::collections::HashMap::new();
    for p in passes.iter_mut() {
        let k = seen.entry(p.at).or_default();
        *k += 1;
        if p.name.is_empty() {
            p.name = format!("{}_{k}", ["after_main", "before_tonemap", "after_tonemap"][p.at as usize]);
        }
    }
    let mut e = world.entity_mut(cam);
    if passes.iter().any(|p| p.prepass) {
        // PrepassRead: msaa_for_3d turned a video's MSAA back on under the pass, refused at its third frame (as #159)
        e.insert((bevy::core_pipeline::prepass::DepthPrepass, bevy::core_pipeline::prepass::NormalPrepass, Msaa::Off, raea_sys_compose::passes::PrepassRead));
    }
    e.insert(FramePasses(passes));
    Ok(())
}

/// Every target a pass reads is written by a pass that runs before it (slot by slot, then in the order written), and
/// no two write one name.
fn check_targets(passes: &[Pass]) -> Result<(), String> {
    let mut order: Vec<&Pass> = passes.iter().collect();
    order.sort_by_key(|p| p.at as u8);
    let mut written: Vec<&str> = Vec::new();
    for p in order {
        for r in &p.reads {
            if !written.contains(&r.as_str()) {
                return Err(format!("FramePass {}: reads the pass target {r:?}, which no pass before it writes (out: {{name: {r:?}}})", p.name));
            }
        }
        if let Some(o) = &p.out {
            if written.contains(&o.name.as_str()) {
                return Err(format!("FramePass {}: two passes write the target {:?}", p.name, o.name));
            }
            written.push(&o.name);
        }
    }
    Ok(())
}

/// Each view's pass targets for this frame, at its Viewport's size times their scale.
fn prepare_targets(mut commands: Commands, views: Query<(Entity, &FramePasses, &ViewTarget, Option<&ExtractedCamera>)>, mut cache: ResMut<TextureCache>, device: Res<RenderDevice>) {
    for (e, passes, target, camera) in &views {
        let outs: Vec<&Out> = passes.0.iter().filter_map(|p| p.out.as_ref()).collect();
        if outs.is_empty() {
            continue;
        }
        let t = target.main_texture();
        let full = camera.and_then(|c| c.physical_viewport_size).unwrap_or(UVec2::new(t.width(), t.height()));
        let mut map = HashMap::new();
        for o in outs {
            let size = (full.as_vec2() * o.scale).round().max(Vec2::ONE).as_uvec2();
            let tex = cache.get(
                &device,
                TextureDescriptor {
                    label: Some("raea_pass_target"),
                    size: Extent3d { width: size.x, height: size.y, depth_or_array_layers: 1 },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: TextureDimension::D2,
                    format: o.format,
                    usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
            );
            map.insert(o.name.clone(), tex);
        }
        commands.entity(e).insert(PassTargets(map));
    }
}

pub fn install(app: &mut App) {
    app.add_plugins(ExtractComponentPlugin::<FramePasses>::default());
    app.add_systems(PostUpdate, follow);
    let Some(render_app) = app.get_sub_app_mut(RenderApp) else { return };
    render_app.add_systems(RenderStartup, init_pipelines);
    // queued before wait_pipelines (RenderSystems::Render), so a pass's first frame has its pipeline
    render_app.add_systems(Render, queue.in_set(RenderSystems::Queue));
    render_app.add_systems(Render, prepare_targets.in_set(RenderSystems::PrepareResources));
    render_app.add_systems(Core3d, (draw::<BEFORE_TONEMAP>.before(tonemapping), draw::<AFTER_TONEMAP>.after(tonemapping)).in_set(Core3dSystems::PostProcess));
    render_app.add_systems(Core3d, draw::<AFTER_MAIN>.after(Core3dSystems::MainPass).before(Core3dSystems::EarlyPostProcess));
}

/// Each pass's uniforms from its row's keyed `uniforms` this frame, as written or inline (a bad one is logged); the
/// camera's passes marked changed only when one has, so they're extracted again.
fn follow(frame: Option<Res<raea_sys_frame::FrameRows>>, mut cams: Query<&mut FramePasses>) {
    let Some(frame) = frame else { return };
    let cols = &frame.cols;
    for mut passes in &mut cams {
        let mut changed = false;
        for pass in passes.bypass_change_detection().0.iter_mut() {
            let Pass { written, inline, slots, .. } = pass;
            if let Some(w) = written.as_mut() {
                let Some(r) = cols.id.iter().position(|i| *i == w.id) else { continue };
                match w.follow(&raea_sys_frame::keyed(|c| frame.at(r, c), "uniforms").unwrap_or_default()) {
                    Ok(c) => changed |= c,
                    Err(e) => error!("FramePass {}: {e}", w.id),
                }
            } else if let Some(i) = inline.as_mut() {
                let Some(r) = cols.id.iter().position(|x| *x == i.id) else { continue };
                let Some(u) = raea_sys_frame::keyed(|c| frame.at(r, c), "uniforms") else { continue };
                match i.follow(&u, slots) {
                    Ok(c) => changed |= c,
                    Err(e) => error!("FramePass {}: {e}", i.id),
                }
            }
        }
        if changed {
            passes.set_changed();
        }
    }
}

#[derive(Resource)]
struct Pipelines {
    plain: BindGroupLayoutDescriptor,
    deep: BindGroupLayoutDescriptor,
    sampler: Sampler,
    ids: HashMap<(u128, TextureFormat, bool), CachedRenderPipelineId>,
    /// a pass as written's pipeline and layout by its shader and format, and its samplers by its shader and their names
    written: HashMap<(u128, TextureFormat), (BindGroupLayoutDescriptor, CachedRenderPipelineId)>,
    samplers: HashMap<(u128, String), Sampler>,
}

const UNIFORM_BYTES: u64 = (16 * (2 + SLOTS)) as u64;

fn init_pipelines(mut commands: Commands, device: Res<RenderDevice>) {
    let tex = || texture_2d(TextureSampleType::Float { filterable: true });
    let samp = || sampler(SamplerBindingType::Filtering);
    let arr = || texture_2d_array(TextureSampleType::Float { filterable: true });
    let size = std::num::NonZeroU64::new(UNIFORM_BYTES);
    let plain = BindGroupLayoutDescriptor::new(
        "raea_frame_pass",
        &BindGroupLayoutEntries::sequential(ShaderStages::FRAGMENT, (tex(), samp(), uniform_buffer_sized(false, size), tex(), samp(), tex(), samp(), tex(), samp(), tex(), samp(), arr(), samp())),
    );
    let deep = BindGroupLayoutDescriptor::new(
        "raea_frame_pass_prepass",
        &BindGroupLayoutEntries::sequential(
            ShaderStages::FRAGMENT,
            (tex(), samp(), uniform_buffer_sized(false, size), tex(), samp(), tex(), samp(), tex(), samp(), tex(), samp(), arr(), samp(), texture_depth_2d(), texture_2d(TextureSampleType::Float { filterable: false })),
        ),
    );
    let sampler = device.create_sampler(&SamplerDescriptor { mag_filter: FilterMode::Linear, min_filter: FilterMode::Linear, ..default() });
    commands.insert_resource(Pipelines { plain, deep, sampler, ids: HashMap::new(), written: HashMap::new(), samplers: HashMap::new() });
}

fn queue(views: Query<(&ViewTarget, &FramePasses)>, pipelines: Option<ResMut<Pipelines>>, fullscreen: Res<FullscreenShader>, cache: Res<PipelineCache>, device: Res<RenderDevice>) {
    let Some(mut p) = pipelines else { return };
    for (target, passes) in &views {
        let format = target.main_texture_format();
        for pass in &passes.0 {
            if let Some(w) = &pass.written {
                if !p.written.contains_key(&(pass.shader, format)) {
                    let layout = BindGroupLayoutDescriptor::new("raea_frame_pass_written", &written::layout(&w.decls));
                    let shader = Handle::Uuid(bevy::asset::uuid::Uuid::from_u128(pass.shader), core::marker::PhantomData);
                    let fragment = FragmentState { shader, entry_point: Some(w.entry.clone().into()), targets: vec![Some(ColorTargetState { format, blend: None, write_mask: ColorWrites::ALL })], ..default() };
                    let id = cache.queue_render_pipeline(RenderPipelineDescriptor { label: Some("raea_frame_pass_written".into()), layout: vec![layout.clone()], vertex: fullscreen.to_vertex_state(), fragment: Some(fragment), ..default() });
                    p.written.insert((pass.shader, format), (layout, id));
                }
                for (name, d) in &w.samplers {
                    p.samplers.entry((pass.shader, name.clone())).or_insert_with(|| device.create_sampler(&d.as_wgpu()));
                }
                continue;
            }
            let format = pass.out.as_ref().map_or(format, |o| o.format);
            let key = (pass.shader, format, pass.prepass);
            if p.ids.contains_key(&key) {
                continue;
            }
            let layout = if pass.prepass { p.deep.clone() } else { p.plain.clone() };
            let id = cache.queue_render_pipeline(RenderPipelineDescriptor {
                label: Some("raea_frame_pass".into()),
                layout: vec![layout],
                vertex: fullscreen.to_vertex_state(),
                fragment: Some(FragmentState {
                    shader: Handle::Uuid(bevy::asset::uuid::Uuid::from_u128(pass.shader), core::marker::PhantomData),
                    targets: vec![Some(ColorTargetState { format, blend: None, write_mask: ColorWrites::ALL })],
                    ..default()
                }),
                ..default()
            });
            p.ids.insert(key, id);
        }
    }
}

type Views<'w, 's> = ViewQuery<'w, 's, (&'static ViewTarget, &'static FramePasses, &'static ExtractedView, Option<&'static ViewPrepassTextures>, Option<&'static ExtractedCamera>, Option<&'static bevy::camera::MainPassResolutionOverride>, Option<&'static raea_sys_compose::passes::Overscan>, Option<&'static PassTargets>)>;

/// The camera's Viewport in its target (x, y, w, h in px), and its size and corner over the target's (the uniforms'
/// `view`); none without a Viewport, the pass then spanning the target.
fn viewport(camera: Option<&ExtractedCamera>) -> Option<([f32; 4], Vec4)> {
    let c = camera?;
    let v = c.viewport.as_ref()?;
    rect(v.physical_position, v.physical_size, c.physical_target_size?)
}

/// A Viewport at `at`, `size` big, in a `target`-sized texture, as `viewport` gives it.
fn rect(at: UVec2, size: UVec2, target: UVec2) -> Option<([f32; 4], Vec4)> {
    let (at, size, t) = (at.as_vec2(), size.as_vec2(), target.as_vec2());
    if t.x <= 0.0 || t.y <= 0.0 || size.x <= 0.0 || size.y <= 0.0 {
        return None;
    }
    Some(([at.x, at.y, size.x, size.y], Vec4::new(size.x / t.x, size.y / t.y, at.x / t.x, at.y / t.y)))
}

/// Where the frame's own view lies in the depth and the normals: the share of the camera's Viewport it takes a side
/// (x, y), and how much wider a side the main pass drew (z). The main pass draws a `part` of the Viewport, from its
/// corner, when the view has a render scale, and `k` wider a side with overscan; the frame is the middle of that.
fn deep(part: Option<UVec2>, port: Option<UVec2>, k: f32) -> Vec3 {
    let share = part.zip(port).filter(|(_, v)| v.x > 0 && v.y > 0).map_or(Vec2::ONE, |(p, v)| p.as_vec2() / v.as_vec2());
    (share / (1.0 + 2.0 * k)).extend(k)
}

/// `draw`'s slots, as `At`'s
const AFTER_MAIN: u8 = 0;
const BEFORE_TONEMAP: u8 = 1;
const AFTER_TONEMAP: u8 = 2;

/// The passes placed at the slot AT (AFTER_MAIN, BEFORE_TONEMAP or AFTER_TONEMAP).
fn draw<const AT: u8>(view: Views<'_, '_>, p: Option<Res<Pipelines>>, cache: Res<PipelineCache>, images: Res<RenderAssets<GpuImage>>, fallback: Res<FallbackImage>, mut ctx: RenderContext) {
    // its time in the run's pass timings (RAEA_BEVY_PASSES, the light check's passes_ms: renderer step 2)
    let rec = ctx.diagnostic_recorder();
    let span = rec.as_deref().map(|r| r.time_span(ctx.command_encoder(), ["raea/framepass_after_main", "raea/framepass_before_tonemap", "raea/framepass_after_tonemap"][AT as usize]));
    (|| {
        let Some(p) = p else { return };
        let at = [At::AfterMain, At::BeforeTonemap, At::AfterTonemap][AT as usize];
        let (target, passes, extracted, prepass, camera, part, over, targets) = view.into_inner();
        // a perspective camera's near plane, from its infinite reverse-Z projection
        let near = extracted.clip_from_view.w_axis.z;
        let port = viewport(camera);
        let view_uv = port.map_or(Vec4::new(1.0, 1.0, 0.0, 0.0), |p| p.1);
        let deep = deep(part.map(|p| p.0), camera.and_then(|c| c.physical_viewport_size), raea_sys_compose::passes::Overscan::drawn(over));
        for pass in passes.0.iter().filter(|x| x.at == at) {
            if let Some(w) = &pass.written {
                let Some((layout, id)) = p.written.get(&(pass.shader, target.main_texture_format())) else { continue };
                let Some(rp) = cache.get_render_pipeline(*id) else { continue };
                let post = target.post_process_write();
                let sampler = |n: &str| p.samplers.get(&(pass.shader, n.to_string())).cloned();
                // over the whole texture, as it reads its frame binding by its own uv: it has no frame() to map
                if let Some(group) = written::group(ctx.render_device(), &cache.get_bind_group_layout(layout), w, post.source, &images, sampler) {
                    blit(&mut ctx, &pass.name, post.destination, rp, &group, None);
                }
                continue;
            }
            let format = pass.out.as_ref().map_or(target.main_texture_format(), |o| o.format);
            let Some(rp) = p.ids.get(&(pass.shader, format, pass.prepass)).and_then(|id| cache.get_render_pipeline(*id)) else { continue };
            // the targets it reads, and the one it writes: a pass whose target isn't made yet waits a frame
            let target_of = |n: &str| targets.and_then(|t| t.0.get(n));
            let Some(read) = pass.reads.iter().map(|r| target_of(r)).collect::<Option<Vec<_>>>() else { continue };
            let out = match &pass.out {
                Some(o) => match target_of(&o.name) {
                    Some(t) => Some(t),
                    None => continue,
                },
                None => None,
            };
            let (depth, normal) = match prepass {
                Some(t) => (t.depth_only_view(), t.normal_view()),
                None => (None, None),
            };
            if pass.prepass && (depth.is_none() || normal.is_none()) {
                continue;
            }
            let mut bytes: Vec<u8> = Vec::with_capacity(UNIFORM_BYTES as usize);
            for v in [Vec4::new(near, deep.x, deep.y, deep.z), view_uv].into_iter().chain(pass.slots.iter().copied()) {
                for f in v.to_array() {
                    bytes.extend_from_slice(&f.to_ne_bytes());
                }
            }
            let buffer = ctx.render_device().create_buffer_with_data(&BufferInitDescriptor { label: Some("raea_frame_pass"), contents: &bytes, usage: BufferUsages::UNIFORM });
            // its images, then the targets it reads, then the fallback image
            let n = pass.textures.len();
            let tex: Vec<(&TextureView, &Sampler)> = (0..TEXTURES)
                .map(|i| match (i < n, read.get(i.wrapping_sub(n))) {
                    (true, _) => match pass.textures.get(i).and_then(|h| images.get(h.id())) {
                        Some(g) => (&g.texture_view, &g.sampler),
                        None => (&fallback.d2.texture_view, &fallback.d2.sampler),
                    },
                    (false, Some(t)) => (&t.default_view, &p.sampler),
                    (false, None) => (&fallback.d2.texture_view, &fallback.d2.sampler),
                })
                .collect();
            let arr = match &pass.array {
                Some(h) => match images.get(h.id()) {
                    Some(a) => a,
                    None => continue,
                },
                None => &fallback.d2_array,
            };
            // a pass with a target reads the frame as it stands and leaves it: no ping-pong flip
            let (source, dest, port) = match out {
                Some(t) => (target.main_texture_view(), &t.default_view, None),
                None => {
                    let post = target.post_process_write();
                    (post.source, post.destination, port.map(|p| p.0))
                }
            };
            let group = if pass.prepass {
                ctx.render_device().create_bind_group(
                    "raea_frame_pass",
                    &cache.get_bind_group_layout(&p.deep),
                    &BindGroupEntries::sequential((
                        source,
                        &p.sampler,
                        buffer.as_entire_binding(),
                        tex[0].0,
                        tex[0].1,
                        tex[1].0,
                        tex[1].1,
                        tex[2].0,
                        tex[2].1,
                        tex[3].0,
                        tex[3].1,
                        &arr.texture_view,
                        &arr.sampler,
                        depth.unwrap(),
                        normal.unwrap(),
                    )),
                )
            } else {
                ctx.render_device().create_bind_group(
                    "raea_frame_pass",
                    &cache.get_bind_group_layout(&p.plain),
                    &BindGroupEntries::sequential((
                        source,
                        &p.sampler,
                        buffer.as_entire_binding(),
                        tex[0].0,
                        tex[0].1,
                        tex[1].0,
                        tex[1].1,
                        tex[2].0,
                        tex[2].1,
                        tex[3].0,
                        tex[3].1,
                        &arr.texture_view,
                        &arr.sampler,
                    )),
                )
            };
            blit(&mut ctx, &pass.name, dest, rp, &group, port);
        }
    })();
    if let Some(s) = span {
        s.end(ctx.command_encoder());
    }
}

/// The pass's full-screen triangle drawn into `dest`, in `port` (x, y, w, h) when the camera has a Viewport, timed as
/// its own pass, raea/pass/NAME. What's outside it (the tag row) no pass after reads: Bevy's upscaling scissors to the
/// Viewport.
fn blit(ctx: &mut RenderContext, name: &str, dest: &TextureView, rp: &RenderPipeline, group: &BindGroup, port: Option<[f32; 4]>) {
    let rec = ctx.diagnostic_recorder();
    let span = rec.as_deref().map(|r| r.time_span(ctx.command_encoder(), format!("raea/pass/{name}")));
    let mut rpass = ctx.command_encoder().begin_render_pass(&RenderPassDescriptor {
        label: Some("raea_frame_pass"),
        color_attachments: &[Some(RenderPassColorAttachment { view: dest, depth_slice: None, resolve_target: None, ops: Operations::default() })],
        depth_stencil_attachment: None,
        timestamp_writes: None,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    if let Some([x, y, w, h]) = port {
        rpass.set_viewport(x, y, w, h, 0.0, 1.0);
    }
    rpass.set_pipeline(rp);
    rpass.set_bind_group(0, group, &[]);
    rpass.draw(0..3, 0..1);
    drop(rpass);
    if let Some(s) = span {
        s.end(ctx.command_encoder());
    }
}

#[cfg(test)]
mod tests;
