// The materials tools/bench/dual draws both ways, and both paths' modules for one (docs/r3f.feature R3F28): the noise
// blob, displaced by its positionNode, and a tiled picture, each put together with the tracer's prelude as the engine
// will (models from a storage buffer, view and projection identity) and with the raster path's camera, its uniforms
// packed into slots and its vertices into buffers. tsl-trace.test.ts validates them; dual-fixtures.ts writes them.
import * as THREE from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
// untyped: @types/three's chained TSL types make tsc take minutes and gigabytes
const { color, float, mix, mx_noise_float, normalLocal, positionLocal, texture, time, uv } = TSLTyped as unknown as Record<string, any>;
import { materialOf } from "../src/input/material";
import { traceOf } from "../src/input/tsl-trace";
import { CLOCK, IDENTITY, THREE_VERTEX, accessors, loaded, slotsOf, textures, type Uniform } from "./wgsl-contract";

export interface Wgsl {
  vertex: string;
  fragment: string;
  uniforms: Uniform[];
}

export function drawn(m: THREE.Material, object?: THREE.Mesh) {
  const mesh = object ?? new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), m);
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
export function blob() {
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
export async function tiled() {
  const map = new THREE.TextureLoader().load("textures/lining.png");
  await loaded();
  const m = new MeshStandardNodeMaterial();
  m.colorNode = texture(map, uv().mul(4)).rgb.mul(color("#d8d5cc"));
  m.roughnessNode = float(0.62);
  return m;
}

/** the three-shader contract's accessors as the tracer binds them (models from a storage buffer, view and projection
 *  identity), or with a camera for the raster path */
function prelude(w: Wgsl, camera: boolean): string {
  const model = "@group(0) @binding(0) var<storage, read> trace_models: array<mat4x4<f32>>;\nfn three_model(i: u32) -> mat4x4<f32> { return trace_models[i]; }\n";
  const view = camera
    ? "struct Cam { view: mat4x4<f32>, proj: mat4x4<f32> };\n@group(0) @binding(1) var<uniform> cam: Cam;\nfn three_view() -> mat4x4<f32> { return cam.view; }\nfn three_projection() -> mat4x4<f32> { return cam.proj; }\n"
    : `fn three_view() -> mat4x4<f32> { return ${IDENTITY}; }\nfn three_projection() -> mat4x4<f32> { return ${IDENTITY}; }\n`;
  const texs = [...new Set([...w.fragment.matchAll(/\btex_(\w+)/g)].map((m) => m[1]))];
  return THREE_VERTEX + model + view + CLOCK + accessors(w.uniforms) + textures(texs);
}

/** both paths' four modules for one material, as tools/bench/dual binds them */
export function modules(w: Wgsl) {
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
export function buffers(w: Wgsl, values: Record<string, number[]>, g: THREE.BufferGeometry) {
  const slots = new Float32Array(64 * 4);
  let at = 0;
  for (const u of w.uniforms) {
    const v = values[u.name] ?? [];
    const cols = slotsOf(u);
    const per = cols > 1 ? cols : v.length;
    for (let c = 0; c < cols; c++) for (let r = 0; r < per; r++) slots[(at + c) * 4 + r] = v[c * per + r] ?? 0;
    at += cols;
  }
  const [p, n, t] = ["position", "normal", "uv"].map((a) => g.getAttribute(a));
  const src = new Float32Array(p.count * 12);
  for (let i = 0; i < p.count; i++) src.set([p.getX(i), p.getY(i), p.getZ(i), 0, n.getX(i), n.getY(i), n.getZ(i), 0, t.getX(i), t.getY(i), 0, 0], i * 12);
  return { slots, src };
}

/** the materials by name */
export const MATERIALS = { blob: async () => blob(), tiled } as const;
