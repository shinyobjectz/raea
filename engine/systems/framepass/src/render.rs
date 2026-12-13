//! The render world's side of the frame passes: each pass's pipeline queued by its shader and format, and the passes
//! drawn at their slot, timed one by one.

use super::*;

#[derive(Resource)]
pub(crate) struct Pipelines {
    plain: BindGroupLayoutDescriptor,
    deep: BindGroupLayoutDescriptor,
    sampler: Sampler,
    ids: HashMap<(u128, TextureFormat, bool, bool), CachedRenderPipelineId>,
    /// a pass as written's pipeline and layout by its shader and format, and its samplers by its shader and their names
    written: HashMap<(u128, TextureFormat), (BindGroupLayoutDescriptor, CachedRenderPipelineId)>,
    samplers: HashMap<(u128, String), Sampler>,
    /// the main pass's ambient occlusion texture's format (bevy_pbr's raea_ssao_format)
    ao: TextureFormat,
}

impl Pipelines {
    /// the format a pass draws in: the frame's, its own target's, or the ambient occlusion texture's
    fn format(&self, pass: &Pass, frame: TextureFormat) -> TextureFormat {
        match &pass.out {
            Some(o) if o.name == targets::AMBIENT_OCCLUSION => self.ao,
            Some(o) => o.format,
            None => frame,
        }
    }
}

/// raea's traced scene for passes that trace it (`Pass::scene`), set each frame by the system that traces it (raea-sys-gi,
/// from raea-sys-rt's world cache): the layouts and groups bound at 0 and 1 (gi.wesl's rays and the radiance cache) and
/// the shader defs its modules are compiled with (SOFT_RT where there are no hardware rays). None where nothing traces
/// the scene this frame: such a pass is then left out, said once.
#[derive(Resource, Clone)]
pub struct SceneGroups {
    pub layouts: [BindGroupLayoutDescriptor; 2],
    pub groups: [BindGroup; 2],
    pub defs: Vec<bevy::shader::ShaderDefVal>,
}

/// near, view, lens, world_from_view's four columns, then the slots (RaeaPass in module())
pub(crate) const UNIFORM_BYTES: u64 = (16 * (7 + SLOTS)) as u64;

pub(crate) fn init_pipelines(mut commands: Commands, device: Res<RenderDevice>, adapter: Res<bevy::render::renderer::RenderAdapter>) {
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
    commands.insert_resource(Pipelines { plain, deep, sampler, ids: HashMap::new(), written: HashMap::new(), samplers: HashMap::new(), ao: bevy::pbr::raea_ssao_format(&adapter) });
}

pub(crate) fn queue(views: Query<(&ViewTarget, &FramePasses)>, pipelines: Option<ResMut<Pipelines>>, scene: Option<Res<SceneGroups>>, fullscreen: Res<FullscreenShader>, cache: Res<PipelineCache>, device: Res<RenderDevice>) {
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
            let format = p.format(pass, format);
            let key = (pass.shader, format, pass.prepass, pass.scene);
            if p.ids.contains_key(&key) {
                continue;
            }
            let own = if pass.prepass { p.deep.clone() } else { p.plain.clone() };
            // a pass that traces the scene: its groups first, its own in group 2 (module()), its modules' defs
            let (layout, shader_defs) = match (pass.scene, &scene) {
                (false, _) => (vec![own], vec![]),
                (true, Some(s)) => (vec![s.layouts[0].clone(), s.layouts[1].clone(), own], s.defs.clone()),
                (true, None) => continue,
            };
            let id = cache.queue_render_pipeline(RenderPipelineDescriptor {
                label: Some("raea_frame_pass".into()),
                layout,
                vertex: fullscreen.to_vertex_state(),
                fragment: Some(FragmentState {
                    shader: Handle::Uuid(bevy::asset::uuid::Uuid::from_u128(pass.shader), core::marker::PhantomData),
                    targets: vec![Some(ColorTargetState { format, blend: None, write_mask: ColorWrites::ALL })],
                    shader_defs,
                    ..default()
                }),
                ..default()
            });
            p.ids.insert(key, id);
        }
    }
}

pub(crate) type Views<'w, 's> = ViewQuery<'w, 's, (&'static ViewTarget, &'static FramePasses, &'static ExtractedView, Option<&'static ViewPrepassTextures>, Option<&'static ExtractedCamera>, Option<&'static bevy::camera::MainPassResolutionOverride>, Option<&'static raea_sys_compose::passes::Overscan>, Option<&'static PassTargets>, Option<&'static bevy::pbr::ScreenSpaceAmbientOcclusionResources>, Option<&'static bevy::pbr::RaeaGiScreen>)>;

/// The camera's Viewport in its target (x, y, w, h in px), and its size and corner over the target's (the uniforms'
/// `view`); none without a Viewport, the pass then spanning the target.
pub(crate) fn viewport(camera: Option<&ExtractedCamera>) -> Option<([f32; 4], Vec4)> {
    let c = camera?;
    let v = c.viewport.as_ref()?;
    rect(v.physical_position, v.physical_size, c.physical_target_size?)
}

/// A Viewport at `at`, `size` big, in a `target`-sized texture, as `viewport` gives it.
pub(crate) fn rect(at: UVec2, size: UVec2, target: UVec2) -> Option<([f32; 4], Vec4)> {
    let (at, size, t) = (at.as_vec2(), size.as_vec2(), target.as_vec2());
    if t.x <= 0.0 || t.y <= 0.0 || size.x <= 0.0 || size.y <= 0.0 {
        return None;
    }
    Some(([at.x, at.y, size.x, size.y], Vec4::new(size.x / t.x, size.y / t.y, at.x / t.x, at.y / t.y)))
}

/// Where the frame's own view lies in the depth and the normals: the share of the camera's Viewport it takes a side
/// (x, y), and how much wider a side the main pass drew (z). The main pass draws a `part` of the Viewport, from its
/// corner, when the view has a render scale, and `k` wider a side with overscan; the frame is the middle of that.
pub(crate) fn deep(part: Option<UVec2>, port: Option<UVec2>, k: f32) -> Vec3 {
    let share = part.zip(port).filter(|(_, v)| v.x > 0 && v.y > 0).map_or(Vec2::ONE, |(p, v)| p.as_vec2() / v.as_vec2());
    (share / (1.0 + 2.0 * k)).extend(k)
}

/// `draw`'s slots, as `At`'s
pub(crate) const BEFORE_MAIN: u8 = At::BeforeMain as u8;
pub(crate) const AFTER_MAIN: u8 = At::AfterMain as u8;
pub(crate) const BEFORE_TONEMAP: u8 = At::BeforeTonemap as u8;
pub(crate) const AFTER_TONEMAP: u8 = At::AfterTonemap as u8;

/// The passes placed at the slot AT (BEFORE_MAIN, AFTER_MAIN, BEFORE_TONEMAP or AFTER_TONEMAP).
pub(crate) fn draw<const AT: u8>(view: Views<'_, '_>, p: Option<Res<Pipelines>>, scene: Option<Res<SceneGroups>>, cache: Res<PipelineCache>, images: Res<RenderAssets<GpuImage>>, fallback: Res<FallbackImage>, zero: Res<bevy::render::texture::FallbackImageZero>, mut ctx: RenderContext) {
    // its time in the run's pass timings (RAEA_BEVY_PASSES, the light check's passes_ms: renderer step 2)
    let rec = ctx.diagnostic_recorder();
    let span = rec.as_deref().map(|r| r.time_span(ctx.command_encoder(), format!("raea/framepass_{}", At::ALL[AT as usize].key())));
    (|| {
        let Some(p) = p else { return };
        let at = At::ALL[AT as usize];
        let (target, passes, extracted, prepass, camera, part, over, targets, ssao, gi) = view.into_inner();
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
                    blit(&mut ctx, &pass.name, post.destination, rp, &[], &group, None);
                }
                continue;
            }
            let format = p.format(pass, target.main_texture_format());
            let groups: &[BindGroup] = match (pass.scene, &scene) {
                (false, _) => &[],
                (true, Some(s)) => &s.groups,
                (true, None) => {
                    static SAID: std::sync::Once = std::sync::Once::new();
                    SAID.call_once(|| warn!("FramePass {}: traces the scene, which nothing traces this frame (a <Camera3d traced> does): left out", pass.name));
                    continue;
                }
            };
            let Some(rp) = p.ids.get(&(pass.shader, format, pass.prepass, pass.scene)).and_then(|id| cache.get_render_pipeline(*id)) else { continue };
            // the targets it reads, and the one it writes: a pass whose target isn't made yet waits a frame
            // the main pass's ambient occlusion is SSAO's texture; its indirect light, as a pass wrote it, else the traced
            // preset's (raea GI's screen), else zeros
            let target_of = |n: &str| match n {
                targets::AMBIENT_OCCLUSION => ssao.map(|s| &s.screen_space_ambient_occlusion_texture.default_view),
                _ => match (targets.and_then(|t| t.0.get(n)), n) {
                    (Some(t), _) => Some(&t.default_view),
                    (None, targets::INDIRECT_LIGHT) => Some(gi.map_or(&zero.texture_view, |g| &g.0)),
                    (None, _) => None,
                },
            };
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
            let proj = extracted.clip_from_view;
            let lens = Vec4::new(1.0 / proj.x_axis.x, 1.0 / proj.y_axis.y, 0.0, 0.0);
            let w = extracted.world_from_view.to_matrix();
            for v in [Vec4::new(near, deep.x, deep.y, deep.z), view_uv, lens, w.x_axis, w.y_axis, w.z_axis, w.w_axis].into_iter().chain(pass.slots.iter().copied()) {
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
                    (false, Some(t)) => (*t, &p.sampler),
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
                Some(t) => (target.main_texture_view(), t, None),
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
            blit(&mut ctx, &pass.name, dest, rp, groups, &group, port);
        }
    })();
    if let Some(s) = span {
        s.end(ctx.command_encoder());
    }
}

/// The pass's full-screen triangle drawn into `dest`, in `port` (x, y, w, h) when the camera has a Viewport, timed as
/// its own pass, raea/pass/NAME. What's outside it (the tag row) no pass after reads: Bevy's upscaling scissors to the
/// Viewport.
pub(crate) fn blit(ctx: &mut RenderContext, name: &str, dest: &TextureView, rp: &RenderPipeline, scene: &[BindGroup], group: &BindGroup, port: Option<[f32; 4]>) {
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
    for (i, g) in scene.iter().enumerate() {
        rpass.set_bind_group(i as u32, g, &[]);
    }
    rpass.set_bind_group(scene.len() as u32, group, &[]);
    rpass.draw(0..3, 0..1);
    drop(rpass);
    if let Some(s) = span {
        s.end(ctx.command_encoder());
    }
}
