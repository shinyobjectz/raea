// A frame pass's module as raea-sys-framepass's module() assembles it, checked by naga where the checker is on this
// machine (tsl-pass.test.ts, tsl-post.test.ts)
import { expect } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { TslPass } from "../src";

const CHECK = process.env.WGSL_CHECK ?? join(process.env.HOME ?? "", "rr-tools/wgsl-check/target/release/wgsl-check");

/** the module raea-sys-framepass's module() makes of a pass (its prelude, with Bevy's FullscreenVertexOutput inline) */
export function assembled(p: TslPass): string {
  const types: Record<number, [string, string]> = { 1: ["f32", ".x"], 2: ["vec2<f32>", ".xy"], 3: ["vec3<f32>", ".xyz"], 4: ["vec4<f32>", ""] };
  const accessors = Object.entries(p.uniforms ?? {}).map(([n, v], i) => {
    const [ty, part] = types[typeof v === "number" ? 1 : v.length];
    return `fn u_${n}() -> ${ty} { return raea_pass.s[${i}]${part}; }`;
  });
  return [
    "struct FullscreenVertexOutput { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };",
    "@group(0) @binding(0) var raea_frame: texture_2d<f32>;",
    "@group(0) @binding(1) var raea_frame_sampler: sampler;",
    "struct RaeaPass { near: vec4<f32>, view: vec4<f32>, lens: vec4<f32>, world_from_view: mat4x4<f32>, s: array<vec4<f32>, 16> };",
    "@group(0) @binding(2) var<uniform> raea_pass: RaeaPass;",
    "fn frame(uv: vec2<f32>) -> vec4<f32> { return textureSampleLevel(raea_frame, raea_frame_sampler, uv, 0.0); }",
    ...(p.prepass
      ? ["@group(0) @binding(13) var raea_depth: texture_depth_2d;", "@group(0) @binding(14) var raea_normal: texture_2d<f32>;", "fn depth(uv: vec2<f32>) -> f32 { return raea_pass.near.x / textureLoad(raea_depth, vec2<i32>(uv * 64.0), 0); }", "fn normal(uv: vec2<f32>) -> vec3<f32> { return textureLoad(raea_normal, vec2<i32>(uv * 64.0), 0).xyz; }", "fn view_position(uv: vec2<f32>) -> vec3<f32> { let d = depth(uv); return vec3<f32>((uv.x * 2.0 - 1.0) * raea_pass.lens.x * d, (1.0 - uv.y * 2.0) * raea_pass.lens.y * d, -d); }", "fn world_position(uv: vec2<f32>) -> vec3<f32> { return (raea_pass.world_from_view * vec4<f32>(view_position(uv), 1.0)).xyz; }"]
      : []),
    ...accessors,
    // its textures, the earlier passes' targets among them, at module()'s bindings 3 + 2i and 4 + 2i
    ...Object.keys(p.textures ?? {}).flatMap((t, i) => [`@group(0) @binding(${3 + 2 * i}) var tex_${t}: texture_2d<f32>;`, `@group(0) @binding(${4 + 2 * i}) var samp_${t}: sampler;`]),
    p.wgsl,
    "@fragment\nfn raea_frame_pass(in: FullscreenVertexOutput) -> @location(0) vec4<f32> { return shade(in); }",
  ].join("\n");
}

export function valid(p: TslPass) {
  if (!existsSync(CHECK)) return;
  const f = join(mkdtempSync(join(tmpdir(), "tsl-pass-")), "pass.wgsl");
  writeFileSync(f, assembled(p));
  const r = spawnSync(CHECK, [f], { encoding: "utf8" });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
}

