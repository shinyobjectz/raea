//! A shader over the frame, written in TypeScript (skills/raea/3d/passes.md): <FramePass wesl|wgsl uniforms textures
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
    texture::{FallbackImage, GpuImage},
    camera::ExtractedCamera,
    view::{ExtractedView, ViewTarget},
    Render, RenderApp, RenderStartup, RenderSystems,
};
use raea_sys_material::shader_material::{uniform, SLOTS, TEXTURES};
use raea_sys_shader::{accessors, defines, register, Inputs};
use serde_json::Value;

pub mod builtin;
mod render;
pub mod targets;
pub mod written;

pub use render::SceneGroups;
pub use targets::{Out, PassTargets};
use render::{draw, init_pipelines, queue, AFTER_MAIN, AFTER_TONEMAP, BEFORE_MAIN, BEFORE_TONEMAP};
#[cfg(test)]
use render::{deep, rect, UNIFORM_BYTES};
use targets::{check_targets, prepare_targets};

/// Where in the frame a pass runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum At {
    /// after the prepasses, before the main pass: the frame isn't drawn yet, so a pass here writes a target (`out`),
    /// reading depth and normals; `ambient_occlusion` is the main pass's own (targets.rs)
    BeforeMain,
    AfterMain,
    BeforeTonemap,
    AfterTonemap,
}

impl At {
    /// in the order they run
    pub const ALL: [At; 4] = [At::BeforeMain, At::AfterMain, At::BeforeTonemap, At::AfterTonemap];

    /// its name in pass names and timings
    pub fn key(self) -> &'static str {
        ["before_main", "after_main", "before_tonemap", "after_tonemap"][self as usize]
    }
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
    /// the one texture array
    pub array: Option<Handle<Image>>,
    /// a pass as written (a <FramePass file>): its own bindings (written.rs)
    pub written: Option<written::Written>,
    /// an inline pass's uniforms, followed frame by frame (`follow`)
    pub inline: Option<Inline>,
    /// the texture it writes in place of the frame
    pub out: Option<Out>,
    /// the targets of earlier passes it reads, in the texture slots after its own images
    pub reads: Vec<String>,
    /// it traces raea's scene, optionally with cached lighting (`<FramePass scene>`): drawn with the scene's groups 0 and 1
    /// (`SceneGroups`), its own bindings in group 2
    pub scene: bool,
}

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

impl FramePasses {
    /// One of them writes the target `name` (the traced preset leaves a view whose passes write `targets::INDIRECT_LIGHT`)
    pub fn writes(&self, name: &str) -> bool {
        self.0.iter().any(|p| p.out.as_ref().is_some_and(|o| o.name == name))
    }
}

/// The module a pass's source is compiled as, in WESL: its bindings and accessors, the source, and the entry point
/// unless it has its own. Bindings: 0 the frame, 1 its sampler, 2 the uniforms (the camera's near plane, the
/// Viewport's place in the texture, then the slots), 3 + 2i a texture and 4 + 2i its sampler, 11 the texture array and
/// 12 its sampler, 13 the depth and 14 the normals with a prepass.
/// With `scene`, the pass uses group 2. Group 0 is the ray scene, group 1 the optional radiance cache
/// (raea_sys_rt::gi and raea_sys_rt::cache, whose functions its source imports).
pub fn module(source: &str, uniforms: &[(String, &'static str)], textures: &[String], array: Option<&str>, prepass: bool, scene: bool) -> String {
    // the source's own imports go first, as WESL has them before any declaration (a pass importing raea_sys_rt::gi's
    // functions to trace the scene)
    let import = |l: &str| l.trim_start().starts_with("import ") || l.trim_start().starts_with("@if(") && l.contains(") import ");
    let own: String = source.lines().filter(|l| import(l)).map(|l| format!("{l}\n")).collect();
    let source: String = source.lines().filter(|l| !import(l)).map(|l| format!("{l}\n")).collect();
    let source = source.as_str();
    let mut m = own;
    m += &String::from(
        "import bevy_core_pipeline::fullscreen_vertex_shader::FullscreenVertexOutput;\n\n\
         @group(0) @binding(0) var raea_frame: texture_2d<f32>;\n\
         @group(0) @binding(1) var raea_frame_sampler: sampler;\n\
         // lens: the projection's 1 / P00 and 1 / P11; world_from_view: the camera's transform\n\
         struct RaeaPass { near: vec4<f32>, view: vec4<f32>, lens: vec4<f32>, world_from_view: mat4x4<f32>, s: array<vec4<f32>, 16> };\n\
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
              fn normal(uv: vec2<f32>) -> vec3<f32> { return normalize(textureLoad(raea_normal, raea_texel(uv, textureDimensions(raea_normal)), 0).xyz * 2.0 - 1.0); }\n\
              // what was drawn at uv, in the camera's space (it looks down -z) and in the world's\n\
              fn view_position(uv: vec2<f32>) -> vec3<f32> { let d = depth(uv); return vec3<f32>((uv.x * 2.0 - 1.0) * raea_pass.lens.x * d, (1.0 - uv.y * 2.0) * raea_pass.lens.y * d, -d); }\n\
              fn world_position(uv: vec2<f32>) -> vec3<f32> { return (raea_pass.world_from_view * vec4<f32>(view_position(uv), 1.0)).xyz; }\n";
    }
    if scene {
        m = m.replace("@group(0)", "@group(2)");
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
        Some("before-main") => At::BeforeMain,
        Some(a) => return Err(format!("a frame pass's `at` is \"before-main\", \"after-main\", \"before-tonemap\" or \"after-tonemap\", got {a:?}")),
    };
    if o.contains_key("file") {
        if o.contains_key("out") {
            return Err("a frame pass from a file writes the frame: out is an inline pass's (wesl or wgsl)".into());
        }
        let (shader, w) = written::build(world, o, &mut image)?;
        return Ok(Pass { name, shader, at, prepass: false, slots: [Vec4::ZERO; SLOTS], textures: vec![], array: None, written: Some(w), inline: None, out: None, reads: vec![], scene: false });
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
    let scene = uses_scene(v)?;
    let (names, mut tnames) = ins.names();
    tnames.extend(reads.iter().map(|r| r.0.clone()));
    let shader = register(world, module(&ins.src, &names, &tnames, ins.array.as_ref().map(|a| a.0.as_str()), prepass, scene), &ins.defs, "raea frame pass", "raea_sys_framepass");
    let inline = Some(Inline::new(names));
    let reads = reads.into_iter().map(|r| r.1).collect();
    Ok(Pass { name, shader, at, prepass, slots: ins.slots(), textures: ins.textures.into_iter().map(|t| t.1).collect(), array: ins.array.map(|a| a.1), written: None, inline, out, reads, scene })
}

/// A camera's own passes, its <FramePass> rows' (`put`)
#[derive(Component, Clone, Default)]
pub struct ProjectPasses(pub Vec<Pass>);

/// The passes a preset puts on a camera, drawn before the project's in each slot: the realistic preset's ambient
/// occlusion (builtin.rs). A project leaves one out with <Camera3d passes>, by its name
#[derive(Component, Clone, Default)]
pub struct PresetPasses(pub Vec<Pass>);

/// SSAO put on a camera only to carry the ambient occlusion texture a pass draws (taken off with it)
#[derive(Component)]
struct SsaoCarrier;

/// The project's passes (ProjectPasses) or a preset's (PresetPasses, empty to take them off) onto a camera (`join`)
pub fn put(world: &mut World, cam: Entity, passes: impl Component) -> Result<(), String> {
    world.entity_mut(cam).insert(passes);
    join(world, cam)
}

/// The camera's passes to draw: its preset's, then its project's, checked and named. With a prepass, its depth and
/// normal prepasses on and its multisampling off (a multisampled prepass texture is another binding type).
fn join(world: &mut World, cam: Entity) -> Result<(), String> {
    let e = world.entity(cam);
    let project = e.get::<ProjectPasses>().map(|p| p.0.clone()).unwrap_or_default();
    let mut passes = targets::yield_to(e.get::<PresetPasses>().map(|p| p.0.clone()).unwrap_or_default(), &project);
    passes.extend(project);
    check_targets(&passes)?;
    // each timed as its own pass (renderer step 2): one with no name is its slot's and its place among that slot's
    let mut seen: std::collections::HashMap<At, usize> = std::collections::HashMap::new();
    for p in passes.iter_mut() {
        let k = seen.entry(p.at).or_default();
        *k += 1;
        if p.name.is_empty() {
            p.name = format!("{}_{k}", p.at.key());
        }
    }
    let mut e = world.entity_mut(cam);
    if passes.iter().any(|p| p.prepass) {
        // PrepassRead: msaa_for_3d turned a video's MSAA back on under the pass, refused at its third frame (as #159)
        e.insert((bevy::core_pipeline::prepass::DepthPrepass, bevy::core_pipeline::prepass::NormalPrepass, Msaa::Off, raea_sys_compose::passes::PrepassRead));
    }
    // a pass drawing the main pass's ambient occlusion: SSAO's texture and shader path, its compute skipped
    if passes.iter().any(|p| p.out.as_ref().is_some_and(|o| o.name == targets::AMBIENT_OCCLUSION)) {
        if !e.contains::<bevy::pbr::ScreenSpaceAmbientOcclusion>() {
            e.insert((bevy::pbr::ScreenSpaceAmbientOcclusion::default(), SsaoCarrier));
        }
        e.insert((bevy::pbr::RaeaOwnAmbientOcclusion, Msaa::Off));
    } else {
        e.remove::<bevy::pbr::RaeaOwnAmbientOcclusion>();
        if e.take::<SsaoCarrier>().is_some() {
            e.remove::<bevy::pbr::ScreenSpaceAmbientOcclusion>();
        }
    }
    e.insert(FramePasses(passes));
    Ok(())
}

/// The same flag at program load (request a ray scene) and pass construction (bind it).
pub fn uses_scene(spec: &Value) -> Result<bool, String> {
    match spec.get("scene") {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(x) => Err(format!("a frame pass's scene is true or false, got {x}")),
    }
}

/// A producer of SceneGroups publishes this frame's bindings here, before pipeline selection.
#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub struct BindScene;

pub fn install(app: &mut App) {
    builtin::declare();
    app.add_plugins(ExtractComponentPlugin::<FramePasses>::default());
    app.add_systems(PostUpdate, follow);
    let Some(render_app) = app.get_sub_app_mut(RenderApp) else { return };
    render_app.add_systems(RenderStartup, init_pipelines);
    // queued before wait_pipelines (RenderSystems::Render), so a pass's first frame has its pipeline
    render_app.add_systems(Render, queue.in_set(RenderSystems::PrepareBindGroups).after(BindScene));
    render_app.add_systems(Render, prepare_targets.in_set(RenderSystems::PrepareResources));
    render_app.add_systems(Core3d, (draw::<BEFORE_TONEMAP>.before(tonemapping), draw::<AFTER_TONEMAP>.after(tonemapping)).in_set(Core3dSystems::PostProcess));
    render_app.add_systems(Core3d, draw::<AFTER_MAIN>.after(Core3dSystems::MainPass).before(Core3dSystems::EarlyPostProcess));
    render_app.add_systems(Core3d, draw::<BEFORE_MAIN>.after(Core3dSystems::Prepass).before(Core3dSystems::MainPass));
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

#[cfg(test)]
mod tests;
