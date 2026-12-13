// A frame pass written in TSL (src/input/tsl-pass.ts): three's builder writes the graph, tslPass wraps it as
// <FramePass>'s shade(), and the module the engine assembles from it (raea-sys-framepass module(): its prelude, the
// uniform accessors, the source, the entry point) is valid WGSL where the checker is on this machine.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Fn, uv, vec3, vec4, uniform, mix, float, positionWorld, mat4 } from "three/tsl";
import * as THREE from "three";
import { tslPass, frame, sceneDepth, sceneNormal } from "../src";

const CHECK = process.env.WGSL_CHECK ?? join(process.env.HOME ?? "", "rr-tools/wgsl-check/target/release/wgsl-check");

/** the module raea-sys-framepass's module() makes of a pass (its prelude, with Bevy's FullscreenVertexOutput inline) */
function assembled(p: ReturnType<typeof tslPass>): string {
  const types: Record<number, [string, string]> = { 1: ["f32", ".x"], 2: ["vec2<f32>", ".xy"], 3: ["vec3<f32>", ".xyz"], 4: ["vec4<f32>", ""] };
  const accessors = Object.entries(p.uniforms ?? {}).map(([n, v], i) => {
    const [ty, part] = types[typeof v === "number" ? 1 : v.length];
    return `fn u_${n}() -> ${ty} { return raea_pass.s[${i}]${part}; }`;
  });
  return [
    "struct FullscreenVertexOutput { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };",
    "@group(0) @binding(0) var raea_frame: texture_2d<f32>;",
    "@group(0) @binding(1) var raea_frame_sampler: sampler;",
    "struct RaeaPass { near: vec4<f32>, view: vec4<f32>, s: array<vec4<f32>, 16> };",
    "@group(0) @binding(2) var<uniform> raea_pass: RaeaPass;",
    "fn frame(uv: vec2<f32>) -> vec4<f32> { return textureSampleLevel(raea_frame, raea_frame_sampler, uv, 0.0); }",
    ...(p.prepass
      ? ["@group(0) @binding(13) var raea_depth: texture_depth_2d;", "@group(0) @binding(14) var raea_normal: texture_2d<f32>;", "fn depth(uv: vec2<f32>) -> f32 { return raea_pass.near.x / textureLoad(raea_depth, vec2<i32>(uv * 64.0), 0); }", "fn normal(uv: vec2<f32>) -> vec3<f32> { return textureLoad(raea_normal, vec2<i32>(uv * 64.0), 0).xyz; }"]
      : []),
    ...accessors,
    p.wgsl,
    "@fragment\nfn raea_frame_pass(in: FullscreenVertexOutput) -> @location(0) vec4<f32> { return shade(in); }",
  ].join("\n");
}

function valid(p: ReturnType<typeof tslPass>) {
  if (!existsSync(CHECK)) return;
  const f = join(mkdtempSync(join(tmpdir(), "tsl-pass-")), "pass.wgsl");
  writeFileSync(f, assembled(p));
  const r = spawnSync(CHECK, [f], { encoding: "utf8" });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
}

describe("tslPass", () => {
  test("a lighting pass on the lit frame: frame, depth and normal, a uniform, the after-main slot", () => {
    const strength = uniform(0.5);
    const tint = uniform(new THREE.Color(1, 0.5, 0.25));
    const p = tslPass(
      Fn(() => {
        const c = frame(uv());
        const sky = sceneNormal(uv()).y.max(0);
        const near = float(1).div(sceneDepth(uv()).add(1));
        return vec4(mix(c.rgb, c.rgb.mul(tint), strength.mul(sky).mul(near)), c.a);
      })(),
      { at: "after-main" },
    );
    expect(p.at).toBe("after-main");
    expect(p.prepass).toEqual({ depth: true, normal: true });
    expect(Object.values(p.uniforms ?? {})).toContainEqual(0.5);
    expect(Object.values(p.uniforms ?? {})).toContainEqual([1, 0.5, 0.25]);
    expect(p.wgsl).toContain("fn shade(in: FullscreenVertexOutput) -> vec4<f32>");
    valid(p);
  });

  test("a grade reading only the frame takes no prepass and a vec3 is drawn opaque", () => {
    const p = tslPass(frame(uv()).rgb.mul(vec3(1.1, 1, 0.9)) as never);
    expect(p.prepass).toBeUndefined();
    expect(p.uniforms).toBeUndefined();
    expect(p.wgsl).toMatch(/vec4<f32>\(.*,\s*1\.0\s*\)/);
    valid(p);
  });

  test("its uniforms are read each call", () => {
    const k = uniform(1);
    const node = frame(uv()).mul(k) as never;
    expect(Object.values(tslPass(node).uniforms ?? {})).toEqual([1]);
    k.value = 3;
    expect(Object.values(tslPass(node).uniforms ?? {})).toEqual([3]);
  });

  test("what needs a mesh is refused with the reason", () => {
    expect(() => tslPass(vec4(positionWorld, 1) as never)).toThrow(/reads .* from a mesh/);
    expect(() => tslPass(vec4(uniform(new THREE.Matrix4()).mul(vec4(frame(uv()).rgb, 1)).xyz, 1) as never)).toThrow(/uniform .* frame pass's uniforms are numbers and vectors/);
    expect(() => tslPass({} as never)).toThrow(/a TSL node/);
  });
});
