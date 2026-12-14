//! K on the GPU. A kernel is a few lines of a small K dialect; it runs once per element `i` of an output, every
//! intermediate fused into one WGSL compute shader (no temporaries in memory between verbs). The same text runs on
//! the CPU through an interpreter, and the two must agree bit for bit: everything is i32 with wrapping arithmetic,
//! truncating division, and fixed loop orders, so there is nothing for a GPU to reorder.
//!
//! The dialect (K's right-to-left evaluation, no precedence: `a*b+c` is `a*(b+c)`):
//!   name:expr          a binding (later lines see it); an output is a binding the caller names as one
//!   + - * %            add, subtract, multiply, divide (truncating); `-x` at the start of an expression negates
//!   !                  mod (truncating remainder)
//!   & |                min, max (K's)
//!   < > =              comparisons, 1 or 0
//!   i                  the element's index
//!   byte[b;k] word[b;k]          the k-th byte / u32 word of input buffer b
//!   pop[x] xor[a;b] or[a;b] and[a;b] shl[a;n] shr[a;n]   bits (shr is arithmetic)
//!   clamp[x;lo;hi] sel[c;a;b] pack[r;g;b;a]               clamp, choose, four bytes into a word
//!   sum[k;n;expr]      +/ over k = 0..n-1 (K's over, in a fixed order)
//!   low[k;n;expr]      &/ over k = 0..n-1: the least (i32 max over none)
//! Lines starting with `/` are comments, as in K.
//! Parsed and interpreted in lang.rs, the render path's kernels as plain Rust in native.rs, and on a wgpu device (the
//! shared one or their own) as WGSL in wgsl.rs.

use std::collections::HashMap;

mod lang;
mod native;
mod wgsl;

pub use lang::*;
pub use native::*;

pub use wgsl::wgsl_tex;

pub struct Gpu {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter: String,
}

pub struct Compiled {
    pub pipeline: wgpu::ComputePipeline,
    buffers: Vec<String>,
    outputs: Vec<String>,
    textures: usize,
    pub wgsl: String,
}

/// Seconds spent in each phase of a GPU run.
#[derive(Debug, Default, Clone)]
pub struct Times {
    pub upload: f64,
    pub compute: f64,
    pub readback: f64,
}

impl Times {
    pub fn json(&self) -> serde_json::Value {
        serde_json::json!({"upload_ms": self.upload * 1e3, "compute_ms": self.compute * 1e3, "readback_ms": self.readback * 1e3})
    }
}

impl Gpu {
    /// Whether this machine has a hardware GPU adapter (a software one, such as lavapipe, doesn't count: the CPU render
    /// is the CPU route). Asked once per process.
    pub fn available() -> bool {
        static A: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *A.get_or_init(|| {
            let instance = wgpu::Instance::new(wgpu::InstanceDescriptor { backends: raea_gpu_device::backends(), ..wgpu::InstanceDescriptor::new_without_display_handle() });
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() }))
                .is_ok_and(|a| a.get_info().device_type != wgpu::DeviceType::Cpu)
        })
    }

    pub fn new() -> Result<Gpu, String> {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor { backends: raea_gpu_device::backends(), ..wgpu::InstanceDescriptor::new_without_display_handle() });
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() }))
            .map_err(|e| format!("no GPU adapter: {e}"))?;
        let info = adapter.get_info();
        // the adapter's own limits: always grantable (the defaults ask for 16 inter-stage variables, more than an A15's
        // 15), and they carry its big storage buffers
        let limits = adapter.limits();
        // timestamps, where the adapter has them (stage timing on the GPU; nothing else depends on them)
        let required_features = adapter.features() & (wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS);
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_limits: limits, required_features, ..Default::default() })).map_err(|e| format!("device: {e}"))?;
        Ok(Gpu { device, queue, adapter: format!("{} ({:?})", info.name, info.backend) })
    }

    pub fn compile(&self, k: &Kernel, buffers: &[&str], scalars: &HashMap<&str, i32>, outputs: &[&str]) -> Result<Compiled, String> {
        self.compile_tex(k, buffers, &[], scalars, outputs)
    }

    pub fn compile_tex(&self, k: &Kernel, buffers: &[&str], textures: &[&str], scalars: &HashMap<&str, i32>, outputs: &[&str]) -> Result<Compiled, String> {
        let src = wgsl_tex(k, buffers, textures, scalars, outputs)?;
        let module = self.device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("k kernel"), source: wgpu::ShaderSource::Wgsl(src.clone().into()) });
        let pipeline = self.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("k kernel"),
            layout: None,
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Ok(Compiled { pipeline, buffers: buffers.iter().map(|s| s.to_string()).collect(), outputs: outputs.iter().map(|s| s.to_string()).collect(), textures: textures.len(), wgsl: src })
    }

    /// Run over elements 0..n; returns the outputs and how long each phase took.
    pub fn run(&self, c: &Compiled, inputs: &[&[u32]], n: usize) -> Result<(Vec<Vec<u32>>, Times), String> {
        self.run_tex(c, inputs, &[], n)
    }

    /// A storage buffer on this device (`bytes` rounded up to a word), optionally filled.
    pub fn buffer(&self, bytes: usize, data: Option<&[u8]>) -> wgpu::Buffer {
        let size = (bytes.max(4) as u64).div_ceil(4) * 4;
        let b = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        if let Some(d) = data {
            // straight from the caller's bytes when they fill whole words (NV12 frames do); padded otherwise
            if d.len() as u64 == size {
                self.queue.write_buffer(&b, 0, d);
            } else {
                let mut d = d.to_vec();
                d.resize(size as usize, 0);
                self.queue.write_buffer(&b, 0, &d);
            }
        }
        b
    }

    /// Run over resident buffers: nothing uploaded, nothing read back (the outputs stay on the GPU). Waits for it
    /// when `wait`, so the caller can time the GPU work; with `ts`, the pass's start and end written to queries `i` and
    /// `i + 1` of a timestamp query set.
    #[allow(clippy::too_many_arguments)]
    pub fn dispatch_ts(&self, c: &Compiled, inputs: &[&wgpu::Buffer], textures: &[&wgpu::TextureView], outputs: &[&wgpu::Buffer], n: usize, wait: bool, ts: Option<(&wgpu::QuerySet, u32)>) {
        use wgpu::util::DeviceExt;
        let groups = n.div_ceil(256) as u32;
        let gx = groups.min(65535).max(1);
        let gy = groups.div_ceil(gx).max(1);
        let shape = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None,
            contents: bytemuck::cast_slice(&[n as u32, gx * 256]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let mut entries: Vec<wgpu::BindGroupEntry> = Vec::new();
        for (b, buf) in inputs.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: b as u32, resource: buf.as_entire_binding() });
        }
        for (t, view) in textures.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: (inputs.len() + t) as u32, resource: wgpu::BindingResource::TextureView(view) });
        }
        let base = inputs.len() + textures.len();
        for (o, buf) in outputs.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: (base + o) as u32, resource: buf.as_entire_binding() });
        }
        entries.push(wgpu::BindGroupEntry { binding: (base + outputs.len()) as u32, resource: shape.as_entire_binding() });
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &c.pipeline.get_bind_group_layout(0), entries: &entries });
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("k run") });
        {
            let timestamp_writes = ts.map(|(q, i)| wgpu::ComputePassTimestampWrites { query_set: q, beginning_of_pass_write_index: Some(i), end_of_pass_write_index: Some(i + 1) });
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor { label: None, timestamp_writes });
            pass.set_pipeline(&c.pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        self.queue.submit([enc.finish()]);
        raea_gpu_device::submitted(&self.queue, "k", "k run");
        if wait {
            let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        }
    }

    /// The first `bytes` of a buffer, read back.
    pub fn read(&self, buf: &wgpu::Buffer, bytes: usize) -> Vec<u8> {
        let size = (bytes as u64).div_ceil(4) * 4;
        let staging = self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("k run") });
        enc.copy_buffer_to_buffer(buf, 0, &staging, 0, size);
        self.queue.submit([enc.finish()]);
        raea_gpu_device::submitted(&self.queue, "k", "k run");
        staging.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        let v = staging.slice(..).get_mapped_range().expect("a mapped buffer")[..bytes].to_vec();
        v
    }

    /// As `run`, with texture views bound after the buffers.
    pub fn run_tex(&self, c: &Compiled, inputs: &[&[u32]], textures: &[&wgpu::TextureView], n: usize) -> Result<(Vec<Vec<u32>>, Times), String> {
        assert_eq!(textures.len(), c.textures);
        use wgpu::util::DeviceExt;
        let mut t = Times::default();
        let t0 = std::time::Instant::now();
        let ins: Vec<wgpu::Buffer> = inputs
            .iter()
            .map(|d| {
                let data: &[u32] = if d.is_empty() { &[0] } else { d };
                self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: None, contents: bytemuck::cast_slice(data), usage: wgpu::BufferUsages::STORAGE })
            })
            .collect();
        let size = (n.max(1) * 4) as u64;
        let outs: Vec<wgpu::Buffer> = c
            .outputs
            .iter()
            .map(|_| self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false }))
            .collect();
        let groups = n.div_ceil(256) as u32;
        let gx = groups.min(65535);
        let gy = groups.div_ceil(gx);
        let shape = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: None,
            contents: bytemuck::cast_slice(&[n as u32, gx * 256]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let layout = c.pipeline.get_bind_group_layout(0);
        let mut entries: Vec<wgpu::BindGroupEntry> = Vec::new();
        for (b, buf) in ins.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: b as u32, resource: buf.as_entire_binding() });
        }
        for (t, view) in textures.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: (ins.len() + t) as u32, resource: wgpu::BindingResource::TextureView(view) });
        }
        let base = ins.len() + textures.len();
        for (o, buf) in outs.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: (base + o) as u32, resource: buf.as_entire_binding() });
        }
        entries.push(wgpu::BindGroupEntry { binding: (base + outs.len()) as u32, resource: shape.as_entire_binding() });
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &layout, entries: &entries });
        self.queue.submit([]);
        self.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| format!("poll: {e}"))?;
        t.upload = t0.elapsed().as_secs_f64();

        let t1 = std::time::Instant::now();
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("k run") });
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&c.pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.dispatch_workgroups(gx, gy, 1);
        }
        self.queue.submit([enc.finish()]);
        raea_gpu_device::submitted(&self.queue, "k", "k run");
        self.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| format!("poll: {e}"))?;
        t.compute = t1.elapsed().as_secs_f64();

        let t2 = std::time::Instant::now();
        let staging: Vec<wgpu::Buffer> = outs
            .iter()
            .map(|_| self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false }))
            .collect();
        let mut enc = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("k run") });
        for (o, s) in outs.iter().zip(&staging) {
            enc.copy_buffer_to_buffer(o, 0, s, 0, size);
        }
        self.queue.submit([enc.finish()]);
        raea_gpu_device::submitted(&self.queue, "k", "k run");
        for s in &staging {
            s.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        }
        self.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| format!("poll: {e}"))?;
        let mut result = Vec::new();
        for s in &staging {
            let v: Vec<u32> = bytemuck::cast_slice(&s.slice(..).get_mapped_range().expect("a mapped buffer")).to_vec();
            result.push(v[..n].to_vec());
        }
        t.readback = t2.elapsed().as_secs_f64();
        let _ = &c.buffers;
        Ok((result, t))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `n` xorshift words from `s`
    fn noise(n: usize, mut s: u64) -> Vec<u32> {
        (0..n)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                s as u32
            })
            .collect()
    }

    /// look_ham.k (every pair of frames' Hamming distance: sum, pop, xor and word over a buffer) on the GPU equals the
    /// interpreter (skipped without a GPU).
    #[test]
    fn gpu_equals_interpreter() {
        if !Gpu::available() {
            return;
        }
        let gpu = Gpu::new().unwrap();
        let frames = 37usize;
        let words = noise(frames * 64, 0x2545_f491_4f6c_dd1d);
        let scalars: HashMap<&str, i32> = [("n", frames as i32)].into();
        let k = crate::parse(include_str!("../kernels/look_ham.k")).unwrap();
        let cpu = crate::Cpu { buffers: [("H", &words[..])].into(), scalars: scalars.clone() };
        let want = cpu.run(&k, frames * frames, &["d"]).unwrap().remove(0);
        let c = gpu.compile(&k, &["H"], &scalars, &["d"]).unwrap();
        let got = gpu.run(&c, &[&words], frames * frames).unwrap().0.remove(0);
        assert_eq!(got, want);
    }

    /// nv12.k packs four bytes with shl, the top one into the sign bit: the WGSL shifts as u32 (a signed shift there
    /// striped bright video on a Windows on ARM GPU, #82), and every byte value packs as the interpreter packs it.
    #[test]
    fn shl_into_the_sign_bit_is_unsigned() {
        let k = crate::parse("b:and[word[F;i];255]\nw:or[or[b;shl[b;8]];or[shl[b;16];shl[b;24]]]").unwrap();
        let src = wgsl_tex(&k, &["F"], &[], &HashMap::new(), &["w"]).unwrap();
        assert!(src.contains("bitcast<i32>(u32(k_b) << (u32((24)) & 31u))"), "{src}");
        if !Gpu::available() {
            return;
        }
        let gpu = Gpu::new().unwrap();
        let words: Vec<u32> = (0..256).collect();
        let cpu = crate::Cpu { buffers: [("F", &words[..])].into(), scalars: HashMap::new() };
        let want = cpu.run(&k, 256, &["w"]).unwrap().remove(0);
        assert_eq!(want[182], 0xb6b6_b6b6);
        let c = gpu.compile(&k, &["F"], &HashMap::new(), &["w"]).unwrap();
        assert_eq!(gpu.run(&c, &[&words], 256).unwrap().0.remove(0), want);
    }

    /// A byte from clamp (or min and max), shifted and or'd into a word, as nv12buf.k packs four luma bytes: the Adreno
    /// X1-85's Vulkan compiler fused the three into a pack that wrote 0xff into the top two bytes of half the words
    /// (#82, found by its reporter: 128,319 of 262,144 wrong) until the bounds took a zero it can't prove (kz); on
    /// random pixels, the GPU equals the interpreter.
    #[test]
    fn a_clamped_byte_packs_as_the_interpreter_packs_it() {
        let luma = |c: &str, at: &str| format!("{c}:word[F;(4*i)+{at}]\ny{c}:clamp[16+shr[(47*and[{c};255])+(157*and[shr[{c};8];255])+(16*and[shr[{c};16];255])+128;8];0;255]\nz{c}:0|255&16+shr[(47*and[{c};255])+(157*and[shr[{c};8];255])+(16*and[shr[{c};16];255])+128;8]\n");
        let src = format!(
            "{}{}{}{}yw:or[or[ya;shl[yb;8]];or[shl[yc;16];shl[yd;24]]]\nzw:or[or[za;shl[zb;8]];or[shl[zc;16];shl[zd;24]]]",
            luma("a", "0"),
            luma("b", "1"),
            luma("c", "2"),
            luma("d", "3")
        );
        let k = crate::parse(&src).unwrap();
        let wgsl = wgsl_tex(&k, &["F"], &[], &HashMap::new(), &["yw", "zw"]).unwrap();
        assert!(wgsl.contains("(0) + kz, (255) + kz)") && wgsl.contains("let kz: i32 = i32(shape.n >> 31u);"), "{wgsl}");
        if !Gpu::available() {
            return;
        }
        let n = 65_536usize;
        let words = noise(4 * n, 0x9e37_79b9_7f4a_7c15);
        let cpu = crate::Cpu { buffers: [("F", &words[..])].into(), scalars: HashMap::new() };
        let want = cpu.run(&k, n, &["yw", "zw"]).unwrap();
        let gpu = Gpu::new().unwrap();
        let c = gpu.compile(&k, &["F"], &HashMap::new(), &["yw", "zw"]).unwrap();
        let got = gpu.run(&c, &[&words], n).unwrap().0;
        for (o, (g, w)) in ["yw", "zw"].iter().zip(got.iter().zip(&want)) {
            let wrong = g.iter().zip(w).filter(|(a, b)| a != b).count();
            assert_eq!(wrong, 0, "{o}: {wrong} of {n} words differ from the interpreter");
        }
    }
}
