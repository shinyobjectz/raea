//! One TSL material drawn both ways and compared pixel for pixel on primary hits (docs/r3f.feature R3F28):
//!   raster  the material's vertex stage and three_surface fragment, rasterized with a camera, its surface (base,
//!           normal and roughness, emission and metalness, world position) written to four targets
//!   trace   trace_prepass (three_vertex with view and projection identity: world positions and varyings a vertex),
//!           primary rays cast on the CPU against those world triangles, each hit shaded by trace_surface in compute
//! The modules, uniforms and vertices are sdk/r3f's: `bun test/dual-fixtures.ts <dir>` in sdk/r3f.
//!   dual <dir> <name>...   exits 1 when a material's coverage differs or a value beyond roughness differs by more
//!                          than TOLERANCE; roughness differs by three's geometric specular AA (screen derivatives,
//!                          which a ray has none of) and is reported, not held to it
use wgpu::util::DeviceExt;

const W: u32 = 320;
const H: u32 = 180;
const FOV_Y: f32 = 45.0 * std::f32::consts::PI / 180.0;
const EYE: [f32; 3] = [0.0, 0.0, 5.0];

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Hit { tri: [u32; 3], front: u32, bary: [f32; 3], lod: f32 }

/// a point or direction, for the CPU's ray-triangle test (Moller-Trumbore)
#[derive(Clone, Copy)]
struct V(f32, f32, f32);

impl V {
    fn minus(self, o: V) -> V {
        V(self.0 - o.0, self.1 - o.1, self.2 - o.2)
    }
    fn dot(self, o: V) -> f32 {
        self.0 * o.0 + self.1 * o.1 + self.2 * o.2
    }
    fn cross(self, o: V) -> V {
        V(self.1 * o.2 - self.2 * o.1, self.2 * o.0 - self.0 * o.2, self.0 * o.1 - self.1 * o.0)
    }
}

/// the most any surface value but roughness may differ: a little over one 8-bit step, for a texture's bilinear filter
/// weights at a sub-ulp UV difference across a hard texel edge
const TOLERANCE: f32 = 5e-3;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        eprintln!("usage: dual <dir> <name>...");
        std::process::exit(2);
    }
    let failed = args[2..].iter().filter(|n| !compare(&args[1], n)).count();
    std::process::exit(failed.min(1) as i32);
}

/// one material drawn both ways; whether they agree
fn compare(dir: &str, name: &str) -> bool {
    let read = |ext: &str| std::fs::read(format!("{dir}/{name}.{ext}")).unwrap_or_else(|e| panic!("{name}.{ext}: {e}"));
    let text = |ext: &str| String::from_utf8(read(ext)).unwrap();
    let stride: u32 = text("stride").trim().parse().unwrap();
    let src: Vec<f32> = bytemuck::cast_slice(&read("src.bin")).to_vec();
    let slots = read("slots.bin");
    let nv = (src.len() / 12) as u32;

    let inst = wgpu::Instance::default();
    let adapter = pollster::block_on(inst.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() })).expect("adapter");
    let (dev, q) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_limits: adapter.limits(), ..Default::default() })).expect("device");
    println!("{name}: {} vertices, stride {stride}, on {}", nv, adapter.get_info().name);

    // camera: at EYE looking down -z, y up (view = translation only, so view space is world space rotated by identity)
    let aspect = W as f32 / H as f32;
    let f = 1.0 / (FOV_Y / 2.0).tan();
    let (near, far) = (0.1f32, 100.0f32);
    let view: [f32; 16] = [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., -EYE[0], -EYE[1], -EYE[2], 1.];
    // right-handed, depth 0..1
    let proj: [f32; 16] = [f / aspect, 0., 0., 0., 0., f, 0., 0., 0., 0., far / (near - far), -1., 0., 0., near * far / (near - far), 0.];
    let ident: [f32; 16] = [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.];
    let cam: Vec<f32> = view.iter().chain(proj.iter()).copied().collect();

    let buf = |data: &[u8], usage: wgpu::BufferUsages| dev.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: None, contents: data, usage });
    let models = buf(bytemuck::cast_slice(&ident), wgpu::BufferUsages::STORAGE);
    let cam_b = buf(bytemuck::cast_slice(&cam), wgpu::BufferUsages::UNIFORM);
    let slots_b = buf(&slots, wgpu::BufferUsages::UNIFORM);
    let src_b = buf(bytemuck::cast_slice(&src), wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::VERTEX);

    // a test picture, one mip level so both paths sample level 0: a coloured checker with a gradient
    let (tw, th) = (64u32, 64u32);
    let mut px = vec![0u8; (tw * th * 4) as usize];
    for y in 0..th { for x in 0..tw {
        let i = ((y * tw + x) * 4) as usize;
        let c = ((x / 8) + (y / 8)) % 2 == 0;
        px[i] = if c { 230 } else { 40 }; px[i + 1] = (x * 4) as u8; px[i + 2] = (y * 4) as u8; px[i + 3] = 255;
    } }
    let tex = dev.create_texture_with_data(&q, &wgpu::TextureDescriptor { label: None, size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: wgpu::TextureFormat::Rgba8UnormSrgb, usage: wgpu::TextureUsages::TEXTURE_BINDING, view_formats: &[] }, wgpu::util::TextureDataOrder::LayerMajor, &px);
    let tex_v = tex.create_view(&Default::default());
    let samp = dev.create_sampler(&wgpu::SamplerDescriptor { address_mode_u: wgpu::AddressMode::Repeat, address_mode_v: wgpu::AddressMode::Repeat, mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default() });

    let all = wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE;
    let storage = |b: u32, ro: bool, vis: wgpu::ShaderStages| wgpu::BindGroupLayoutEntry { binding: b, visibility: vis, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Storage { read_only: ro }, has_dynamic_offset: false, min_binding_size: None }, count: None };
    let uniform = |b: u32| wgpu::BindGroupLayoutEntry { binding: b, visibility: all, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None };
    let ro_vis = wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT | wgpu::ShaderStages::COMPUTE;
    let g0 = dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[storage(0, true, ro_vis), uniform(1)] });
    let g2 = dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[uniform(0),
        wgpu::BindGroupLayoutEntry { binding: 1, visibility: all, ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false }, count: None },
        wgpu::BindGroupLayoutEntry { binding: 2, visibility: all, ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None }] });
    let g1_empty = dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[] });
    let c = wgpu::ShaderStages::COMPUTE;
    let g1_pre = dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[storage(0, true, c), storage(1, false, c)] });
    let g1_sur = dev.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[storage(0, true, c), storage(1, true, c), storage(2, false, c)] });
    let bg = |l: &wgpu::BindGroupLayout, e: &[wgpu::BindingResource]| {
        let entries: Vec<wgpu::BindGroupEntry> = (0u32..).zip(e).map(|(binding, resource)| wgpu::BindGroupEntry { binding, resource: resource.clone() }).collect();
        dev.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: l, entries: &entries })
    };
    let b0 = bg(&g0, &[models.as_entire_binding(), cam_b.as_entire_binding()]);
    let b2 = bg(&g2, &[slots_b.as_entire_binding(), wgpu::BindingResource::TextureView(&tex_v), wgpu::BindingResource::Sampler(&samp)]);
    let b1_empty = bg(&g1_empty, &[]);
    let module = |ext: &str| dev.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some(ext), source: wgpu::ShaderSource::Wgsl(text(ext).into()) });

    // ---- raster
    let fmt = wgpu::TextureFormat::Rgba32Float;
    let targets: Vec<wgpu::Texture> = (0..4).map(|_| dev.create_texture(&wgpu::TextureDescriptor { label: None, size: wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: fmt, usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC, view_formats: &[] })).collect();
    let depth = dev.create_texture(&wgpu::TextureDescriptor { label: None, size: wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: wgpu::TextureFormat::Depth32Float, usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[] });
    let rl = dev.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&g0), Some(&g1_empty), Some(&g2)], immediate_size: 0 });
    let vs = module("raster.vert.wgsl");
    let fs = module("raster.frag.wgsl");
    let ct = Some(wgpu::ColorTargetState { format: fmt, blend: None, write_mask: wgpu::ColorWrites::ALL });
    let rp = dev.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: None, layout: Some(&rl),
        vertex: wgpu::VertexState { module: &vs, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &[Some(wgpu::VertexBufferLayout { array_stride: 48, step_mode: wgpu::VertexStepMode::Vertex, attributes: &[
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 16, shader_location: 1 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x2, offset: 32, shader_location: 2 }] })] },
        fragment: Some(wgpu::FragmentState { module: &fs, entry_point: Some("fs"), compilation_options: Default::default(), targets: &[ct.clone(), ct.clone(), ct.clone(), ct] }),
        primitive: wgpu::PrimitiveState { cull_mode: Some(wgpu::Face::Back), front_face: wgpu::FrontFace::Ccw, ..Default::default() },
        depth_stencil: Some(wgpu::DepthStencilState { format: wgpu::TextureFormat::Depth32Float, depth_write_enabled: Some(true), depth_compare: Some(wgpu::CompareFunction::Less), stencil: Default::default(), bias: Default::default() }),
        multisample: Default::default(), multiview_mask: None, cache: None,
    });
    let views: Vec<wgpu::TextureView> = targets.iter().map(|t| t.create_view(&wgpu::TextureViewDescriptor { label: Some("surface target"), ..Default::default() })).collect();
    let dv = depth.create_view(&Default::default());
    let mut enc = dev.create_command_encoder(&Default::default());
    {
        let att: Vec<_> = views.iter().map(|v| Some(wgpu::RenderPassColorAttachment { view: v, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store } })).collect();
        let mut p = enc.begin_render_pass(&wgpu::RenderPassDescriptor { label: None, color_attachments: &att, depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment { view: &dv, depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }), stencil_ops: None }), timestamp_writes: None, occlusion_query_set: None, multiview_mask: None });
        p.set_pipeline(&rp);
        p.set_bind_group(0, &b0, &[]); p.set_bind_group(1, &b1_empty, &[]); p.set_bind_group(2, &b2, &[]);
        p.set_vertex_buffer(0, src_b.slice(..));
        p.draw(0..nv, 0..1);
    }
    let row = (W * 16).div_ceil(256) * 256;
    let reads: Vec<wgpu::Buffer> = (0..4).map(|_| dev.create_buffer(&wgpu::BufferDescriptor { label: None, size: (row * H) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false })).collect();
    for (t, b) in targets.iter().zip(&reads) {
        enc.copy_texture_to_buffer(t.as_image_copy(), wgpu::TexelCopyBufferInfo { buffer: b, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: None } }, wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 });
    }

    // ---- trace pre-pass
    let out_size = (nv * stride * 16) as u64;
    let out_b = dev.create_buffer(&wgpu::BufferDescriptor { label: None, size: out_size, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false });
    let out_r = dev.create_buffer(&wgpu::BufferDescriptor { label: None, size: out_size, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
    let pl = dev.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&g0), Some(&g1_pre), Some(&g2)], immediate_size: 0 });
    let pm = module("prepass.wgsl");
    let pp = dev.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: None, layout: Some(&pl), module: &pm, entry_point: Some("trace_prepass"), compilation_options: Default::default(), cache: None });
    let b1_pre = bg(&g1_pre, &[src_b.as_entire_binding(), out_b.as_entire_binding()]);
    {
        let mut p = enc.begin_compute_pass(&Default::default());
        p.set_pipeline(&pp);
        p.set_bind_group(0, &b0, &[]); p.set_bind_group(1, &b1_pre, &[]); p.set_bind_group(2, &b2, &[]);
        p.dispatch_workgroups(nv.div_ceil(64), 1, 1);
    }
    enc.copy_buffer_to_buffer(&out_b, 0, &out_r, 0, out_size);
    q.submit([enc.finish()]);
    let map = |b: &wgpu::Buffer| -> Vec<f32> {
        b.slice(..).map_async(wgpu::MapMode::Read, |r| r.unwrap());
        dev.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let v = bytemuck::cast_slice(&b.slice(..).get_mapped_range().unwrap()).to_vec();
        b.unmap();
        v
    };
    let outv = map(&out_r);
    let raster: Vec<Vec<f32>> = reads.iter().map(|b| map(b)).collect();
    let rpx = |t: usize, x: u32, y: u32| -> [f32; 4] { let i = ((y * row / 4) + x * 4) as usize; [raster[t][i], raster[t][i + 1], raster[t][i + 2], raster[t][i + 3]] };

    // ---- primary hits on the CPU, against the pre-pass's world triangles
    let wp = |i: u32| { let b = (i * stride * 4) as usize; V(outv[b], outv[b + 1], outv[b + 2]) };
    let th2 = (FOV_Y / 2.0).tan();
    let mut hits = vec![Hit { tri: [0; 3], front: 0, bary: [0.0; 3], lod: 0.0 }; (W * H) as usize];
    let mut hit_px = vec![false; (W * H) as usize];
    for y in 0..H { for x in 0..W {
        let nx = ((x as f32 + 0.5) / W as f32) * 2.0 - 1.0;
        let ny = 1.0 - ((y as f32 + 0.5) / H as f32) * 2.0;
        let d = V(nx * th2 * aspect, ny * th2, -1.0);
        let mut best = f32::INFINITY;
        for t in 0..nv / 3 {
            let (a, b, cc) = (wp(t * 3), wp(t * 3 + 1), wp(t * 3 + 2));
            let (e1, e2) = (b.minus(a), cc.minus(a));
            let pv = d.cross(e2);
            let det = e1.dot(pv);
            if det.abs() < 1e-12 { continue; }
            let inv = 1.0 / det;
            let tv = V(EYE[0], EYE[1], EYE[2]).minus(a);
            let u = tv.dot(pv) * inv;
            if !(0.0..=1.0).contains(&u) { continue; }
            let qv = tv.cross(e1);
            let v = d.dot(qv) * inv;
            if v < 0.0 || u + v > 1.0 { continue; }
            let dist = e2.dot(qv) * inv;
            if dist > 0.0 && dist < best {
                best = dist;
                let front = e1.cross(e2).dot(d) < 0.0;
                hits[(y * W + x) as usize] = Hit { tri: [t * 3, t * 3 + 1, t * 3 + 2], front: front as u32, bary: [1.0 - u - v, u, v], lod: 0.0 };
                hit_px[(y * W + x) as usize] = front;
            }
        }
    } }

    // ---- trace surface
    let n = (W * H) as u64;
    let hits_b = buf(bytemuck::cast_slice(&hits), wgpu::BufferUsages::STORAGE);
    let sh_size = n * 64;
    let sh_b = dev.create_buffer(&wgpu::BufferDescriptor { label: None, size: sh_size, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false });
    let sh_r = dev.create_buffer(&wgpu::BufferDescriptor { label: None, size: sh_size, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
    let sl = dev.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&g0), Some(&g1_sur), Some(&g2)], immediate_size: 0 });
    let sm = module("surface.wgsl");
    let sp = dev.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: None, layout: Some(&sl), module: &sm, entry_point: Some("trace_shade"), compilation_options: Default::default(), cache: None });
    // the surface kernel reads varyings from the pre-pass's output buffer
    let b1_sur = bg(&g1_sur, &[out_b.as_entire_binding(), hits_b.as_entire_binding(), sh_b.as_entire_binding()]);
    let mut enc = dev.create_command_encoder(&Default::default());
    {
        let mut p = enc.begin_compute_pass(&Default::default());
        p.set_pipeline(&sp);
        p.set_bind_group(0, &b0, &[]); p.set_bind_group(1, &b1_sur, &[]); p.set_bind_group(2, &b2, &[]);
        p.dispatch_workgroups((n as u32).div_ceil(64), 1, 1);
    }
    enc.copy_buffer_to_buffer(&sh_b, 0, &sh_r, 0, sh_size);
    q.submit([enc.finish()]);
    let shaded = map(&sh_r);

    // ---- compare
    let names = ["base", "normal.xyz", "roughness", "emissive.xyz", "metalness", "world.xyz"];
    let mut maxd = [0f32; 6];
    let mut sumsq = [0f64; 6];
    let mut cnt = [0u64; 6];
    let (mut both, mut only_r, mut only_t) = (0u32, 0u32, 0u32);
    let mut worst_px = (0u32, 0u32, 0f32);
    for y in 0..H { for x in 0..W {
        let i = (y * W + x) as usize;
        let r_cov = rpx(3, x, y)[3] > 0.5;
        let t_cov = hit_px[i];
        match (r_cov, t_cov) { (true, true) => both += 1, (true, false) => { only_r += 1; continue } (false, true) => { only_t += 1; continue } _ => continue }
        let s = |k: usize| -> [f32; 4] { let b = i * 16 + k * 4; [shaded[b], shaded[b + 1], shaded[b + 2], shaded[b + 3]] };
        let pairs: [(Vec<f32>, Vec<f32>); 6] = [
            (rpx(0, x, y).to_vec(), s(0).to_vec()),
            (rpx(1, x, y)[..3].to_vec(), s(1)[..3].to_vec()),
            (vec![rpx(1, x, y)[3]], vec![s(1)[3]]),
            (rpx(2, x, y)[..3].to_vec(), s(2)[..3].to_vec()),
            (vec![rpx(2, x, y)[3]], vec![s(2)[3]]),
            (rpx(3, x, y)[..3].to_vec(), s(3)[..3].to_vec()),
        ];
        for (k, (a, b)) in pairs.iter().enumerate() {
            for (p, q) in a.iter().zip(b) {
                let d = (p - q).abs();
                if d > maxd[k] { maxd[k] = d; if k == 0 { worst_px = (x, y, d); } }
                sumsq[k] += (d as f64) * (d as f64); cnt[k] += 1;
            }
        }
    } }
    println!("coverage: both {both}, raster only {only_r}, trace only {only_t}");
    for k in 0..6 { println!("  {:<13} max |d| {:.2e}   rms {:.2e}", names[k], maxd[k], (sumsq[k] / cnt[k].max(1) as f64).sqrt()); }
    println!("  worst base pixel ({}, {}) {:.2e}", worst_px.0, worst_px.1, worst_px.2);
    // a picture of each: base colour side by side (raster | trace), as PPM
    let mut ppm = format!("P6 {} {} 255\n", W * 2, H).into_bytes();
    for y in 0..H { for half in 0..2 { for x in 0..W {
        let c = if half == 0 { rpx(0, x, y) } else if hit_px[(y * W + x) as usize] { let b = ((y * W + x) * 16) as usize; [shaded[b], shaded[b + 1], shaded[b + 2], 1.0] } else { [0.0; 4] };
        for ch in 0..3 { ppm.push((c[ch].clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0) as u8); }
    } } }
    std::fs::write(format!("{dir}/{name}.parity.ppm"), ppm).unwrap();
    let ok = only_r == 0 && only_t == 0 && both > 0 && [0, 1, 3, 4, 5].iter().all(|&k| maxd[k] <= TOLERANCE);
    println!("{name}: {}", if ok { "the same" } else { "DIFFERENT" });
    ok
}
