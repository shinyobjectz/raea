// The engine's three-shader contract (engine/systems/shader/src/three's doc comment), stood in for the tests that compile
// TSL's WGSL with naga (tsl.test.ts, tsl-trace.test.ts) and for tools/bench/dual's fixtures: the vertex the engine
// hands three_vertex, the uniforms packed into 64 vec4 slots with an accessor each, and the textures after them.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Uniform {
  name: string;
  type: string;
  array?: number;
}

export const THREE_VERTEX =
  "struct ThreeVertex { position: vec3<f32>, normal: vec3<f32>, uv: vec2<f32>, color: vec4<f32>, a0: vec4<f32>, a1: vec4<f32>, a2: vec4<f32>, a3: vec4<f32>, instance: u32 }\n";

export const IDENTITY = "mat4x4<f32>(vec4<f32>(1.0, 0.0, 0.0, 0.0), vec4<f32>(0.0, 1.0, 0.0, 0.0), vec4<f32>(0.0, 0.0, 1.0, 0.0), vec4<f32>(0.0, 0.0, 0.0, 1.0))";

export const CLOCK = "fn three_camera_position() -> vec3<f32> { return vec3<f32>(0.0); }\nfn three_time() -> f32 { return 0.0; }\n";

/** how many vec4 slots a uniform takes */
export function slotsOf(u: Uniform): number {
  return (u.type.startsWith("mat4") ? 4 : u.type.startsWith("mat3") ? 3 : 1) * (u.array ?? 1);
}

/** the slots' uniform buffer and an accessor a uniform (u_NAME), in order */
export function accessors(uniforms: Uniform[]): string {
  let p = "struct Slots { s: array<vec4<f32>, 64> };\n@group(2) @binding(0) var<uniform> slots: Slots;\n";
  let k = 0;
  for (const u of uniforms) {
    const s = (i: number) => (u.array ? `slots.s[${k + i}u + i]` : `slots.s[${k + i}]`);
    const body: Record<string, string> = {
      f32: `${s(0)}.x`, i32: `i32(${s(0)}.x)`, u32: `u32(${s(0)}.x)`, "vec2<f32>": `${s(0)}.xy`, "vec3<f32>": `${s(0)}.xyz`, "vec4<f32>": s(0),
      "mat3x3<f32>": `mat3x3<f32>(${s(0)}.xyz, ${s(1)}.xyz, ${s(2)}.xyz)`, "mat4x4<f32>": `mat4x4<f32>(${s(0)}, ${s(1)}, ${s(2)}, ${s(3)})`,
    };
    p += `fn u_${u.name}(${u.array ? "i: u32" : ""}) -> ${u.type} { return ${body[u.type]}; }\n`;
    k += slotsOf(u);
  }
  return p;
}

/** each texture and its sampler, after the slots */
export function textures(names: string[]): string {
  return names.map((t, i) => `@group(2) @binding(${1 + 2 * i}) var tex_${t}: texture_2d<f32>;\n@group(2) @binding(${2 + 2 * i}) var samp_${t}: sampler;\n`).join("");
}

/** the stand-in images arrive a microtask after load(), as a loader's do */
export const loaded = () => new Promise((r) => setTimeout(r, 0));

/** a WGSL validator, where it's on this machine: naga (`NAGA=/path/to/naga`, or `naga` on PATH), else wgsl-check (naga
 *  as a library, `WGSL_CHECK` or its build beside raea: wgsl-pass.ts's), which takes a file the same way */
const wgslCheck = process.env.WGSL_CHECK ?? join(process.env.HOME ?? "", "rr-tools/wgsl-check/target/release/wgsl-check");
export const naga = process.env.NAGA ?? Bun.which("naga") ?? (existsSync(wgslCheck) ? wgslCheck : undefined);

/** `src` compiled by naga, or thrown with naga's complaint; nothing where there's no naga */
export function validate(name: string, src: string) {
  if (!naga) return;
  const f = join(mkdtempSync(join(tmpdir(), "raea-wgsl-")), `${name}.wgsl`);
  writeFileSync(f, src);
  const r = Bun.spawnSync([naga, f]);
  if (r.exitCode !== 0) throw new Error(`naga refused ${name}:\n${r.stdout.toString()}${r.stderr.toString()}\n--- source ---\n${src}`);
}
