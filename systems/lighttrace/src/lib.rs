//! The light that bounces, traced on the GPU (docs/bake.feature BK3): each texel's paths through the model's own
//! triangles by wgpu's ray queries (Metal, Vulkan, DX12), on raea-gpu-device, the process's one shared device. A bake
//! runs offline, before any frame, so it builds its own BLAS and TLAS from the meshes it bakes rather than reading
//! systems/rt's from a Bevy render world; the kernel's WGSL (wgsl/diffuse.wgsl) is a module rt can include as it is.
//! A device without ray queries is refused with the reason, and the composition renders unbaked.

pub mod glossy;
#[cfg(test)]
mod tests;

use wgpu::util::DeviceExt;

/// What a triangle sends on: its base colour (times its texture's, when it has one) and the light it gives off, linear RGB;
/// how much of it is a metal, how rough its glossy layers are, and the F0 of the dielectric layer over the rest (0: none,
/// and with no metal either it's Lambert).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Surface {
    pub albedo: [f32; 3],
    pub emission: [f32; 3],
    pub metallic: f32,
    pub roughness: f32,
    pub f0: f32,
    /// its texture's place in `World::textures`
    pub texture: Option<u32>,
}

/// A colour texture: sRGB, 8 bits a channel (red in the low byte), top row first.
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u32>,
}

/// The world a bake traces: triangles in world space, each with its surface; a UV a vertex (or none at all).
pub struct World<'a> {
    pub positions: &'a [[f32; 3]],
    pub triangles: &'a [[u32; 3]],
    pub surfaces: &'a [Surface],
    pub uvs: &'a [[f32; 2]],
    pub textures: &'a [Image],
}

/// The sky: a panorama (its middle straight ahead, -Z) at its strength, turned counter-clockwise from above.
#[derive(Clone, Debug)]
pub struct Sky {
    pub width: u32,
    pub height: u32,
    /// linear RGB, top row first
    pub rgb: Vec<[f32; 3]>,
    pub strength: f32,
    pub rotation: f32,
}

impl Sky {
    /// One light from everywhere.
    pub fn even(rgb: [f32; 3]) -> Sky {
        Sky { width: 1, height: 1, rgb: vec![rgb], strength: 1.0, rotation: 0.0 }
    }
}

/// The sun: out at the texel (it stays live), in at every bounce after.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sun {
    /// toward it
    pub dir: [f32; 3],
    /// its irradiance on a surface facing it, linear RGB, in the sky's units
    pub irradiance: [f32; 3],
    /// half its disk's angle, radians
    pub half_angle: f32,
}

/// A texel that starts only at its point (`Starts::open`).
pub const CENTRE: u32 = 1 << 16;

/// What's traced from: each texel's point (BK2, already off its surface) and normal; the two sides of its footprint,
/// and which of the 4 x 4 points over it are open (a bit each, row by row; `CENTRE` alone for its point only, 0 when it's
/// inside other geometry and left at zero for BK4 to fill); and the offset each bounce leaves its surface by.
pub struct Starts<'a> {
    pub origin: &'a [[f32; 3]],
    pub normal: &'a [[f32; 3]],
    pub sides: &'a [[[f32; 3]; 2]],
    pub open: &'a [u32],
    pub offset: f32,
}

#[derive(Clone, Debug)]
pub struct Settings {
    /// samples a texel
    pub samples: u32,
    /// a path's most bounces
    pub bounces: u32,
    /// samples a texel in each pass: a pass short enough that the machine stays responsive
    pub per_pass: u32,
    pub sky: Sky,
    pub sun: Option<Sun>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { samples: 512, bounces: 4, per_pass: 16, sky: Sky::even([1.0; 3]), sun: None }
    }
}

/// Texels a dispatch: under wgpu's 65,535 workgroups of 64, and short enough that the GPU stays the machine's.
const CHUNK: u32 = 1 << 18;

/// The light reaching each texel (the mean its cosine-weighted rays bring back), in `from`'s order; inside texels 0.
pub fn trace(world: &World, from: &Starts, s: &Settings, progress: &mut dyn FnMut(u32, u32)) -> Result<Vec<[f32; 3]>, String> {
    let n = from.origin.len();
    if from.normal.len() != n || from.open.len() != n || from.sides.len() != n || world.surfaces.len() != world.triangles.len() {
        return Err("trace: the texels' origins, normals, sides and open starts, and the triangles' surfaces, must match".into());
    }
    if s.sky.rgb.is_empty() || s.sky.rgb.len() != (s.sky.width * s.sky.height) as usize {
        return Err("trace: the sky's picture doesn't match its size".into());
    }
    let textured = world.surfaces.iter().any(|s| s.texture.is_some());
    if (textured && world.uvs.len() != world.positions.len()) || world.surfaces.iter().any(|s| s.texture.is_some_and(|t| t as usize >= world.textures.len())) {
        return Err("trace: a textured surface needs its texture and a UV on every vertex".into());
    }
    if n == 0 || world.triangles.is_empty() {
        return Ok(vec![[0.0; 3]; n]);
    }
    let (_, adapter, device, queue) = raea_gpu_device::device()?;
    if !device.features().contains(wgpu::Features::EXPERIMENTAL_RAY_QUERY) {
        let info = adapter.get_info();
        return Err(format!("the light bake needs ray queries, which this GPU doesn't offer ({} on {:?}): the composition renders unbaked", info.name, info.backend));
    }
    // every GPU error is the bake's: caught here and returned, never a black map kept as if it were light
    let scopes = [wgpu::ErrorFilter::Validation, wgpu::ErrorFilter::OutOfMemory, wgpu::ErrorFilter::Internal].map(|f| device.push_error_scope(f));
    let light = dispatch(&device, &queue, world, from, s, progress);
    let errors: Vec<String> = scopes.into_iter().rev().filter_map(|g| pollster::block_on(g.pop())).map(|e| e.to_string()).collect();
    if !errors.is_empty() {
        return Err(format!("the light bake's trace failed on the GPU: {}", errors.join("; ")));
    }
    light
}

/// The passes over a device known to have ray queries, and the texels' light read back.
fn dispatch(device: &wgpu::Device, queue: &wgpu::Queue, world: &World, from: &Starts, s: &Settings, progress: &mut dyn FnMut(u32, u32)) -> Result<Vec<[f32; 3]>, String> {
    let n = from.origin.len();
    let tlas = accel(device, queue, world);
    let vec4 = |v: [f32; 3], w: f32| [v[0], v[1], v[2], w];
    let mut uvs = world.uvs.to_vec();
    uvs.resize(world.positions.len(), [0.0; 2]);
    let positions: Vec<[f32; 4]> = world.positions.iter().zip(&uvs).map(|(p, uv)| vec4(*p, uv[0])).collect();
    let vs: Vec<f32> = uvs.iter().map(|uv| uv[1]).collect();
    let firsts: Vec<u32> = world.textures.iter().scan(0u32, |at, t| Some(std::mem::replace(at, *at + t.rgba.len() as u32))).collect();
    let surfaces: Vec<[u32; 16]> = world.surfaces.iter().map(|s| {
        let tex = s.texture.map_or([0; 4], |k| [1, firsts[k as usize], world.textures[k as usize].width, world.textures[k as usize].height]);
        let mut row = [0u32; 16];
        for k in 0..3 {
            (row[k], row[4 + k]) = (s.albedo[k].to_bits(), s.emission[k].to_bits());
        }
        row[8..12].copy_from_slice(&tex);
        row[12..15].copy_from_slice(&[s.metallic, s.roughness, s.f0].map(f32::to_bits));
        row
    }).collect();
    let mut images: Vec<u32> = world.textures.iter().flat_map(|t| t.rgba.iter().copied()).collect();
    if images.is_empty() {
        images.push(0);
    }
    let sky: Vec<[f32; 4]> = s.sky.rgb.iter().map(|c| vec4(c.map(|x| x * s.sky.strength), 0.0)).chain(glossy::table()).collect();
    let texels: Vec<[f32; 4]> = (0..n).flat_map(|i| [vec4(from.origin[i], f32::from_bits(from.open[i])), vec4(from.normal[i], 0.0), vec4(from.sides[i][0], 0.0), vec4(from.sides[i][1], 0.0)]).collect();
    let storage = |label: &str, bytes: &[u8], usage: wgpu::BufferUsages| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some(label), contents: bytes, usage: wgpu::BufferUsages::STORAGE | usage });
    let index: Vec<u32> = world.triangles.iter().flatten().copied().collect();
    let bufs = [
        storage("lightbake positions", bytemuck::cast_slice(&positions), wgpu::BufferUsages::empty()),
        storage("lightbake indices", bytemuck::cast_slice(&index), wgpu::BufferUsages::empty()),
        storage("lightbake surfaces", bytemuck::cast_slice(&surfaces), wgpu::BufferUsages::empty()),
        storage("lightbake texels", bytemuck::cast_slice(&texels), wgpu::BufferUsages::empty()),
        storage("lightbake accum", &vec![0u8; n * 16], wgpu::BufferUsages::COPY_SRC),
    ];
    let more = [
        storage("lightbake vs", bytemuck::cast_slice(&vs), wgpu::BufferUsages::empty()),
        storage("lightbake textures", bytemuck::cast_slice(&images), wgpu::BufferUsages::empty()),
        storage("lightbake sky", bytemuck::cast_slice(&sky), wgpu::BufferUsages::empty()),
    ];
    let params = device.create_buffer(&wgpu::BufferDescriptor { label: Some("lightbake params"), size: 80, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let src = format!("enable wgpu_ray_query;\n{}\n{}\n{}", include_str!("wgsl/diffuse.wgsl"), include_str!("wgsl/glossy.wgsl"), include_str!("wgsl/trace.wgsl"));
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("lightbake trace"), source: wgpu::ShaderSource::Wgsl(src.into()) });
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor { label: Some("lightbake trace"), layout: None, module: &module, entry_point: Some("main"), compilation_options: Default::default(), cache: None });
    let mut entries = vec![wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::AccelerationStructure(&tlas) }];
    let all = bufs.iter().chain(std::iter::once(&params)).chain(&more);
    entries.extend(all.enumerate().map(|(k, b)| wgpu::BindGroupEntry { binding: k as u32 + 1, resource: b.as_entire_binding() }));
    let bind = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("lightbake trace"), layout: &pipeline.get_bind_group_layout(0), entries: &entries });
    let passes = s.samples.div_ceil(s.per_pass.max(1));
    for pass in 0..passes {
        let per = s.per_pass.max(1).min(s.samples - pass * s.per_pass.max(1));
        for first in (0..n as u32).step_by(CHUNK as usize) {
            let mut p = [0u32; 20];
            if let Some(sun) = &s.sun {
                let l = sun.dir.iter().map(|x| x * x).sum::<f32>().sqrt();
                for k in 0..3 {
                    (p[k], p[4 + k]) = ((sun.dir[k] / l).to_bits(), sun.irradiance[k].to_bits());
                }
                p[3] = sun.half_angle.cos().to_bits();
            }
            let end = (first + CHUNK).min(n as u32);
            (p[8], p[9], p[10], p[11], p[12], p[13]) = (end, pass * s.per_pass.max(1), per, s.bounces, from.offset.to_bits(), first);
            (p[14], p[15], p[16]) = (s.sky.width, s.sky.height, s.sky.rotation.to_bits());
            queue.write_buffer(&params, 0, bytemuck::cast_slice(&p));
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("lightbake pass") });
            {
                let mut cp = enc.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("lightbake pass"), timestamp_writes: None });
                cp.set_pipeline(&pipeline);
                cp.set_bind_group(0, &bind, &[]);
                cp.dispatch_workgroups((end - first).div_ceil(64), 1, 1);
            }
            queue.submit([enc.finish()]);
            device.poll(wgpu::PollType::Wait { submission_index: None, timeout: Some(std::time::Duration::from_secs(120)) }).map_err(|e| format!("the light bake's pass {pass}: {e}"))?;
        }
        progress(pass + 1, passes);
    }
    let acc = read(device, queue, &bufs[4], n * 16)?;
    let acc: &[[f32; 4]] = bytemuck::cast_slice(&acc);
    // a pass the GPU dropped, or light that isn't a number, is an error here: never kept as a dark or a broken map
    let wrong = acc.iter().zip(from.open).filter(|(a, open)| a[3] != if **open == 0 { 0.0 } else { s.samples as f32 } || !a.iter().all(|c| c.is_finite())).count();
    if wrong > 0 {
        return Err(format!("the light bake's trace came back wrong on {wrong} of {n} texels (not {} samples each, or light that isn't finite)", s.samples));
    }
    Ok(acc.iter().map(|a| if a[3] > 0.0 { [a[0] / a[3], a[1] / a[3], a[2] / a[3]] } else { [0.0; 3] }).collect())
}

/// The world's one BLAS (its triangles, opaque) under a TLAS of one instance where it stands.
fn accel(device: &wgpu::Device, queue: &wgpu::Queue, world: &World) -> wgpu::Tlas {
    let input = |label: &str, bytes: &[u8]| device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some(label), contents: bytes, usage: wgpu::BufferUsages::BLAS_INPUT });
    let index: Vec<u32> = world.triangles.iter().flatten().copied().collect();
    let (vb, ib) = (input("lightbake blas vertices", bytemuck::cast_slice(world.positions)), input("lightbake blas indices", bytemuck::cast_slice(&index)));
    let size = wgpu::BlasTriangleGeometrySizeDescriptor { vertex_format: wgpu::VertexFormat::Float32x3, vertex_count: world.positions.len() as u32, index_format: Some(wgpu::IndexFormat::Uint32), index_count: Some(index.len() as u32), flags: wgpu::AccelerationStructureGeometryFlags::OPAQUE };
    let flags = (wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE, wgpu::AccelerationStructureUpdateMode::Build);
    let blas = device.create_blas(&wgpu::CreateBlasDescriptor { label: Some("lightbake blas"), flags: flags.0, update_mode: flags.1 }, wgpu::BlasGeometrySizeDescriptors::Triangles { descriptors: vec![size.clone()] });
    let mut tlas = device.create_tlas(&wgpu::CreateTlasDescriptor { label: Some("lightbake tlas"), flags: flags.0, update_mode: flags.1, max_instances: 1 });
    *tlas.get_mut_single(0).expect("a TLAS of one") = Some(wgpu::TlasInstance::new(&blas, [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0], 0, 0xff));
    let entry = wgpu::BlasBuildEntry {
        blas: &blas,
        geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry { size: &size, vertex_buffer: &vb, first_vertex: 0, vertex_stride: 12, index_buffer: Some(&ib), first_index: Some(0), transform_buffer: None, transform_buffer_offset: None }]),
    };
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("lightbake accel") });
    enc.build_acceleration_structures([&entry], [&tlas]);
    queue.submit([enc.finish()]);
    tlas
}

/// A storage buffer's bytes back on the CPU.
fn read(device: &wgpu::Device, queue: &wgpu::Queue, buf: &wgpu::Buffer, size: usize) -> Result<Vec<u8>, String> {
    let back = device.create_buffer(&wgpu::BufferDescriptor { label: Some("lightbake readback"), size: size as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("lightbake readback") });
    enc.copy_buffer_to_buffer(buf, 0, &back, 0, size as u64);
    queue.submit([enc.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    back.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    device.poll(wgpu::PollType::Wait { submission_index: None, timeout: Some(std::time::Duration::from_secs(60)) }).map_err(|e| format!("the light bake's readback: {e}"))?;
    rx.recv().map_err(|e| e.to_string())?.map_err(|e| format!("the light bake's readback: {e}"))?;
    let bytes = back.slice(..).get_mapped_range().map_err(|e| format!("the light bake's readback: {e}"))?.to_vec();
    Ok(bytes)
}
