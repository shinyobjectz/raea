// A lit TSL material compiled a second time, for a tracer (docs/r3f.feature R3F28, src/input/tsl-trace.ts): the
// rewrites that make fragment code legal in compute, and two materials' trace modules (the noise blob, displaced by
// its positionNode; a textured one), each put together with the tracer's prelude as the engine will and validated by
// naga when NAGA names it. RAEA_DUAL_OUT=<dir> writes both paths' modules, uniforms and vertices for
// tools/bench/dual, which draws each material both ways and compares them pixel for pixel.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as THREE from "three";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
// untyped: @types/three's chained TSL types make tsc take minutes and gigabytes
const { color, float, mix, mx_noise_float, normalLocal, positionLocal, texture, time, uv } = TSLTyped as unknown as Record<string, any>;
import { materialOf } from "../src/input/material";
import { standInImages } from "../src/input/texture";
import { computeSafe, traceOf, varyingsOf } from "../src/input/tsl-trace";

standInImages();

interface Wgsl {
  vertex: string;
  fragment: string;
  uniforms: { name: string; type: string; array?: number }[];
}

function drawn(m: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), m);
  const s = new THREE.Scene();
  s.add(mesh, new THREE.DirectionalLight("#ffffff", 2));
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
  camera.position.set(0, 0, 5);
  s.updateMatrixWorld();
  camera.updateMatrixWorld();
  const part = materialOf(m, false, { object: mesh, scene: s, camera, time: 0 });
  const props = part.props as { wgsl?: Wgsl; uniforms: Record<string, number[]> };
  return { part, wgsl: props.wgsl, values: props.uniforms, geometry: mesh.geometry };
}

/** the noise blob: displaced, noise-coloured, its own roughness, metalness and glow */
function blob() {
  const m = new MeshStandardNodeMaterial();
  const n = mx_noise_float(positionLocal.mul(2).add(time.mul(0.5)));
  m.positionNode = positionLocal.add(normalLocal.mul(n.mul(0.3)));
  m.colorNode = mix(color("#ff7744"), color("#3355ff"), n.mul(0.5).add(0.5));
  m.roughnessNode = float(0.35);
  m.metalnessNode = n.mul(0.2).add(0.1);
  m.emissiveNode = color("#220800");
  return m;
}

/** a picture tiled four times, tinted: the implicit-LOD sample compute can't take */
async function tiled() {
  const map = new THREE.TextureLoader().load("textures/lining.png");
  await new Promise((r) => setTimeout(r, 0));
  const m = new MeshStandardNodeMaterial();
  m.colorNode = texture(map, uv().mul(4)).rgb.mul(color("#d8d5cc"));
  m.roughnessNode = float(0.62);
  return m;
}

/** the three-shader contract's accessors as the tracer binds them (view and projection identity), or with a camera
 *  for the raster path; the uniforms packed into 64 vec4 slots, the material's textures after them */
function prelude(w: Wgsl, camera: boolean): string {
  let p = "struct ThreeVertex { position: vec3<f32>, normal: vec3<f32>, uv: vec2<f32>, color: vec4<f32>, a0: vec4<f32>, a1: vec4<f32>, a2: vec4<f32>, a3: vec4<f32>, instance: u32 }\n";
  p += "@group(0) @binding(0) var<storage, read> trace_models: array<mat4x4<f32>>;\nfn three_model(i: u32) -> mat4x4<f32> { return trace_models[i]; }\n";
  p += camera
    ? "struct Cam { view: mat4x4<f32>, proj: mat4x4<f32> };\n@group(0) @binding(1) var<uniform> cam: Cam;\nfn three_view() -> mat4x4<f32> { return cam.view; }\nfn three_projection() -> mat4x4<f32> { return cam.proj; }\n"
    : "const I4 = mat4x4<f32>(vec4<f32>(1.0, 0.0, 0.0, 0.0), vec4<f32>(0.0, 1.0, 0.0, 0.0), vec4<f32>(0.0, 0.0, 1.0, 0.0), vec4<f32>(0.0, 0.0, 0.0, 1.0));\nfn three_view() -> mat4x4<f32> { return I4; }\nfn three_projection() -> mat4x4<f32> { return I4; }\n";
  p += "fn three_camera_position() -> vec3<f32> { return vec3<f32>(0.0); }\nfn three_time() -> f32 { return 0.0; }\n";
  p += "struct Slots { s: array<vec4<f32>, 64> };\n@group(2) @binding(0) var<uniform> slots: Slots;\n";
  let k = 0;
  for (const u of w.uniforms) {
    const s = (i: number) => (u.array ? `slots.s[${k + i}u + i]` : `slots.s[${k + i}]`);
    const body: Record<string, string> = {
      f32: `${s(0)}.x`, i32: `i32(${s(0)}.x)`, u32: `u32(${s(0)}.x)`, "vec2<f32>": `${s(0)}.xy`, "vec3<f32>": `${s(0)}.xyz`, "vec4<f32>": s(0),
      "mat3x3<f32>": `mat3x3<f32>(${s(0)}.xyz, ${s(1)}.xyz, ${s(2)}.xyz)`, "mat4x4<f32>": `mat4x4<f32>(${s(0)}, ${s(1)}, ${s(2)}, ${s(3)})`,
    };
    p += `fn u_${u.name}(${u.array ? "i: u32" : ""}) -> ${u.type} { return ${body[u.type]}; }\n`;
    k += (u.type.startsWith("mat4") ? 4 : u.type.startsWith("mat3") ? 3 : 1) * (u.array ?? 1);
  }
  const texs = [...new Set([...w.fragment.matchAll(/\btex_(\w+)/g)].map((m) => m[1]))];
  texs.forEach((t, i) => (p += `@group(2) @binding(${1 + 2 * i}) var tex_${t}: texture_2d<f32>;\n@group(2) @binding(${2 + 2 * i}) var samp_${t}: sampler;\n`));
  return p;
}

/** both paths' four modules for one material, as tools/bench/dual binds them */
function modules(w: Wgsl) {
  const t = traceOf(w.vertex, w.fragment);
  const trace = prelude(w, false);
  const raster = prelude(w, true);
  return {
    stride: t.stride,
    prepass:
      trace +
      "@group(1) @binding(0) var<storage, read> trace_src: array<vec4<f32>>;\nfn trace_vertex_count() -> u32 { return arrayLength(&trace_src) / 3u; }\n" +
      "fn trace_vertex(i: u32) -> ThreeVertex { let a = trace_src[i * 3u]; let b = trace_src[i * 3u + 1u]; let c = trace_src[i * 3u + 2u]; return ThreeVertex(a.xyz, b.xyz, c.xy, vec4<f32>(1.0), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0), u32(a.w)); }\n" +
      "@group(1) @binding(1) var<storage, read_write> trace_out: array<vec4<f32>>;\n" +
      t.prepass,
    // a kernel shading every hit, so trace_surface is checked inside a compute entry point
    surface:
      trace +
      "@group(1) @binding(0) var<storage, read> trace_varyings: array<vec4<f32>>;\n@group(1) @binding(1) var<storage, read> trace_hits: array<TraceHit>;\n" +
      "@group(1) @binding(2) var<storage, read_write> trace_shaded: array<ThreeSurface>;\n" +
      t.surface +
      "\n@compute @workgroup_size(64)\nfn trace_shade(@builtin(global_invocation_id) id: vec3<u32>) {\n\tif (id.x >= arrayLength(&trace_hits)) { return; }\n\ttrace_shaded[id.x] = trace_surface(trace_hits[id.x]);\n}\n",
    vert:
      raster +
      w.vertex +
      "\n@vertex fn vs(@location(0) p: vec3<f32>, @location(1) n: vec3<f32>, @location(2) t: vec2<f32>, @builtin(instance_index) i: u32) -> ThreeVaryings {\n\tvar o = three_vertex(ThreeVertex(p, n, t, vec4<f32>(1.0), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0), i));\n\to.three_instance = i;\n\treturn o;\n}\n",
    frag:
      raster +
      w.fragment +
      "\nstruct RasterOut { @location(0) base: vec4<f32>, @location(1) normal: vec4<f32>, @location(2) emissive: vec4<f32>, @location(3) world: vec4<f32> };\n" +
      "@fragment fn fs(v: ThreeVaryings, @builtin(front_facing) f: bool) -> RasterOut {\n\tlet s = three_surface(v, f);\n\treturn RasterOut(s.base, s.normal, s.emissive, s.world);\n}\n",
  };
}

/** the uniforms in their slots, and the vertices as three vec4s each (position and instance, normal, uv) */
function buffers(w: Wgsl, values: Record<string, number[]>, g: THREE.BufferGeometry) {
  const slots = new Float32Array(64 * 4);
  let at = 0;
  for (const u of w.uniforms) {
    const v = values[u.name] ?? [];
    const cols = u.type.startsWith("mat4") ? 4 : u.type.startsWith("mat3") ? 3 : 1;
    const per = cols > 1 ? cols : v.length;
    for (let c = 0; c < cols; c++) for (let r = 0; r < per; r++) slots[(at + c) * 4 + r] = v[c * per + r] ?? 0;
    at += cols;
  }
  const [p, n, t] = ["position", "normal", "uv"].map((a) => g.getAttribute(a));
  const src = new Float32Array(p.count * 12);
  for (let i = 0; i < p.count; i++) src.set([p.getX(i), p.getY(i), p.getZ(i), 0, n.getX(i), n.getY(i), n.getZ(i), 0, t.getX(i), t.getY(i), 0, 0], i * 12);
  return { slots, src };
}

const naga = process.env.NAGA ?? Bun.which("naga");

function validate(name: string, src: string) {
  if (!naga) return;
  const f = join(mkdtempSync(join(tmpdir(), "raea-trace-")), `${name}.wgsl`);
  writeFileSync(f, src);
  const r = Bun.spawnSync([naga, f]);
  if (r.exitCode !== 0) throw new Error(`naga refused ${name}:\n${r.stdout.toString()}${r.stderr.toString()}`);
}

describe("a lit TSL material compiled for the tracer (R3F28)", () => {
  test("textureSample takes the hit's level, nested ones too, and screen derivatives are zero", () => {
    const s = computeSafe("let a = textureSample(t, s, f(textureSample(u, v, w).xy)); let b = dpdx(n) + fwidth(m * (2.0));");
    expect(s).toBe("let a = textureSampleLevel(t, s, f(textureSampleLevel(u, v, w, trace_lod).xy), trace_lod); let b = ((n) * 0.0) + ((m * (2.0)) * 0.0);");
    expect(() => computeSafe("textureSampleBias(t, s, uv, 1.0)")).toThrow(/no compute form/);
  });

  test("the varyings: flat ones kept flat, the clip position left out", () => {
    const v = varyingsOf("struct ThreeVaryings {\n\t@location( 1 ) @interpolate( flat ) three_instance : u32,\n\t@location( 0 ) v_uv : vec2<f32>,\n\t@builtin( position ) clip : vec4<f32>\n};");
    expect(v).toEqual([
      { name: "three_instance", type: "u32", flat: true, slot: 0 },
      { name: "v_uv", type: "vec2<f32>", flat: false, slot: 1 },
    ]);
  });

  test("an unlit material (its own fragmentNode) isn't a surface the tracer shades", () => {
    const m = new MeshBasicNodeMaterial();
    m.colorNode = mix(color("#ff0000"), color("#0000ff"), uv().x);
    const w = drawn(m).wgsl;
    expect(w).toBeDefined();
    expect(() => traceOf(w!.vertex, w!.fragment)).toThrow(/only a lit material/);
  });

  for (const [name, make] of [["blob", async () => blob()], ["tiled", tiled]] as const) {
    test(`${name}: a pre-pass kernel and a surface function, valid WGSL with the tracer's prelude`, async () => {
      const d = drawn(await make());
      expect(d.part.type).toBe("ThreeShaderMaterial");
      const m = modules(d.wgsl!);
      expect(m.prepass).toContain("fn trace_prepass(");
      expect(m.surface).toContain("fn trace_surface(hit: TraceHit) -> ThreeSurface");
      expect(m.surface).not.toMatch(/\btextureSample\s*\(|\bdpd[xy]\s*\(/);
      if (name === "blob") expect(m.prepass).toContain("mx_perlin_noise_float");
      for (const stage of ["prepass", "surface", "vert", "frag"] as const) validate(`${name}.${stage}`, m[stage]);
      const out = process.env.RAEA_DUAL_OUT;
      if (!out) return;
      mkdirSync(out, { recursive: true });
      const b = buffers(d.wgsl!, d.values, d.geometry);
      for (const [ext, data] of [
        ["prepass.wgsl", m.prepass], ["surface.wgsl", m.surface], ["raster.vert.wgsl", m.vert], ["raster.frag.wgsl", m.frag], ["stride", String(m.stride)],
        ["slots.bin", Buffer.from(b.slots.buffer)], ["src.bin", Buffer.from(b.src.buffer)],
      ] as const) writeFileSync(join(out, `${name}.${ext}`), data);
    });
  }
});
