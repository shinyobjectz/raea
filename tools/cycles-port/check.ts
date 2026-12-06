// tools/cycles-port's check: the WGSL port (cycles_bsdf.wgsl) run on this machine's GPU through WebGPU (Deno's, on
// wgpu, as raea draws) over the oracle's inputs, each output held to what Cycles' own code gave (oracle.json, made by
// oracle.sh). Exits 1 when any function drifts past its tolerance.
//   deno run --allow-read tools/cycles-port/check.ts [--json]
const here = new URL(".", import.meta.url).pathname;
const oracle: { cycles: string; inputs: number[][]; outputs: number[][] } = JSON.parse(await Deno.readTextFile(`${here}oracle.json`));
const port = await Deno.readTextFile(`${here}cycles_bsdf.wgsl`);

// the outputs, in oracle.cpp's order, and how far each may stray: relative to its size, or absolute near zero
const NAMES = ["bsdf_D<GGX>", "bsdf_D<BECKMANN>", "bsdf_G<GGX>", "bsdf_G<BECKMANN>", "bsdf_lambda<GGX>", "fresnel_dielectric_cos", "fresnel_dielectric_Fss", "fresnel_f82_B", "fresnel_f82", "vndf.x", "vndf.y", "vndf.z"];
const REL = 2e-5, ABS = 2e-6;
// a sampled direction's components are held absolutely: near the disk's rim sqrt(1 - x^2) cancels, and the GPU's sin
// and cos differ from the CPU's in the last bits (case 1809: z 0.0074 off by 1e-5, a 1e-5 radian turn)
const DIR_ABS = 1e-4;

const entry = `
@group(0) @binding(0) var<storage, read> ins: array<f32>;
@group(0) @binding(1) var<storage, read_write> outs: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let k = id.x;
  if (k >= arrayLength(&ins) / 12u) { return; }
  let i = k * 12u;
  let ax = ins[i]; let ay = ins[i + 1u]; let c = ins[i + 2u]; let eta = ins[i + 3u];
  let f0 = ins[i + 4u]; let f82 = ins[i + 5u]; let r = vec2<f32>(ins[i + 6u], ins[i + 7u]);
  let wi = vec3<f32>(ins[i + 8u], ins[i + 9u], ins[i + 10u]);
  let a2 = ax * ax;
  let b = fresnel_f82_b(f0, f82);
  let h = microfacet_ggx_sample_vndf(wi, ax, ay, r);
  outs[i] = bsdf_d_ggx(a2, c); outs[i + 1u] = bsdf_d_beckmann(a2, c);
  outs[i + 2u] = bsdf_g2_ggx(a2, c, wi.z); outs[i + 3u] = bsdf_g2_beckmann(a2, c, wi.z);
  outs[i + 4u] = bsdf_lambda_ggx(a2, c); outs[i + 5u] = fresnel_dielectric_cos(c, eta);
  outs[i + 6u] = fresnel_dielectric_fss(eta); outs[i + 7u] = b; outs[i + 8u] = fresnel_f82(c, f0, b);
  outs[i + 9u] = h.x; outs[i + 10u] = h.y; outs[i + 11u] = h.z;
}`;

const adapter = await navigator.gpu.requestAdapter();
if (!adapter) throw new Error("no GPU adapter: WebGPU found none on this machine");
const dev = await adapter.requestDevice();
const mod = dev.createShaderModule({ code: port + entry });
const info = await mod.getCompilationInfo();
const errs = info.messages.filter((m) => m.type === "error");
if (errs.length) throw new Error(`cycles_bsdf.wgsl: ${errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join("; ")}`);
const pipe = dev.createComputePipeline({ layout: "auto", compute: { module: mod, entryPoint: "main" } });
const n = oracle.inputs.length;
const flat = new Float32Array(oracle.inputs.flat());
const inBuf = dev.createBuffer({ size: flat.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
dev.queue.writeBuffer(inBuf, 0, flat);
const outBuf = dev.createBuffer({ size: flat.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
const read = dev.createBuffer({ size: flat.byteLength, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
const bg = dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: inBuf } }, { binding: 1, resource: { buffer: outBuf } }] });
const enc = dev.createCommandEncoder();
const pass = enc.beginComputePass();
pass.setPipeline(pipe);
pass.setBindGroup(0, bg);
pass.dispatchWorkgroups(Math.ceil(n / 64));
pass.end();
enc.copyBufferToBuffer(outBuf, 0, read, 0, flat.byteLength);
dev.queue.submit([enc.finish()]);
await read.mapAsync(GPUMapMode.READ);
const gpu = new Float32Array(read.getMappedRange().slice(0));

const rows = NAMES.map((name, f) => {
  let worst = 0, at = -1, bad = 0;
  for (let k = 0; k < n; k++) {
    const want = oracle.outputs[k][f], got = gpu[k * 12 + f];
    const err = Math.abs(got - want);
    const allowed = name.startsWith("vndf.") ? DIR_ABS : Math.max(ABS, REL * Math.abs(want));
    const r = name.startsWith("vndf.") ? err : err / Math.max(Math.abs(want), 1e-30);
    if (!(err <= allowed)) bad++;
    if (Number.isFinite(want) && r > worst && Math.abs(want) > ABS) { worst = r; at = k; }
  }
  return { name, worst, at, bad };
});
if (Deno.args.includes("--json")) console.log(JSON.stringify({ cycles: oracle.cycles, adapter: adapter.info?.description ?? "", cases: n, rows }));
else {
  console.log(`cycles ${oracle.cycles.slice(0, 10)}, ${n} cases on ${adapter.info?.description || adapter.info?.vendor || "the GPU"}`);
  for (const r of rows) console.log(`  ${r.bad ? "FAIL" : "ok  "} ${r.name.padEnd(24)} worst ${r.name.startsWith("vndf.") ? "absolute" : "relative"} ${r.worst.toExponential(2)}${r.bad ? `, ${r.bad} past tolerance (case ${r.at})` : ""}`);
}
Deno.exit(rows.some((r) => r.bad) ? 1 : 0);
