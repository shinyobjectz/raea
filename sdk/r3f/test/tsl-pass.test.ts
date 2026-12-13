// A frame pass written in TSL (src/input/tsl-pass.ts): three's builder writes the graph, tslPass wraps it as
// <FramePass>'s shade(), and the module the engine assembles from it (raea-sys-framepass module(): its prelude, the
// uniform accessors, the source, the entry point) is valid WGSL where the checker is on this machine.
import { describe, expect, test } from "bun:test";
import { valid } from "./wgsl-pass";
import { Fn, uv, vec3, vec4, uniform, mix, float, positionWorld, mat4 } from "three/tsl";
import * as THREE from "three";
import { tslPass, frame, sceneDepth, sceneNormal, scenePosition, passTexture } from "../src";
import { FramePass } from "../../render/src/3d/framepass";

describe("tslPass", () => {
  test("a pass split in two: the first writes its own half-size target, the second reads it (renderer step 2, G-b)", () => {
    const term = tslPass(Fn(() => vec4(sceneDepth(uv()).min(10).div(10), 0, 0, 1))(), { at: "after-main", name: "ao", out: { name: "ao", scale: 0.5, format: "r16float" } });
    expect(term.out).toEqual({ name: "ao", scale: 0.5, format: "r16float" });
    expect(term.textures).toBeUndefined();
    valid(term);
    const apply = tslPass(Fn(() => vec4(frame(uv()).rgb.mul(passTexture("ao", uv()).x), 1))(), { at: "after-main", name: "ao_apply" });
    expect(apply.textures).toEqual({ ao: { pass: "ao" } });
    expect(apply.out).toBeUndefined();
    valid(apply);
    // the component sends a target read as it is, not as an image to load
    const el = FramePass(apply) as unknown as { props: { "data-props": string } };
    expect(JSON.parse(el.props["data-props"]).shader.textures).toEqual({ ao: { pass: "ao" } });
    expect(() => FramePass({ ...term, out: { name: "a b" } })).toThrow(/out is/);
    expect(() => passTexture("a-b", uv())).toThrow(/letters, digits/);
  });

  test("a pass reads the world position of what was drawn (the depth prepass and the camera)", () => {
    const p = tslPass(Fn(() => vec4(frame(uv()).rgb.mul(scenePosition(uv()).y.mul(0.1).clamp(0, 1)), 1))(), { at: "after-main" });
    expect(p.prepass).toEqual({ depth: true });
    expect(p.wgsl).toContain("world_position(");
    valid(p);
  });

  test("the main pass's ambient occlusion as a before-main pass (renderer step 2, G-c)", () => {
    const ao = tslPass(Fn(() => vec4(float(1).sub(sceneNormal(uv()).y.abs().mul(0.5)), 0, 0, 1))(), { at: "before-main", name: "ao", out: { name: "ambient_occlusion" } });
    expect(ao.at).toBe("before-main");
    expect(ao.prepass).toEqual({ normal: true });
    valid(ao);
    expect(() => FramePass(ao)).not.toThrow();
    expect(() => FramePass({ ...ao, at: "before-light" as never })).toThrow(/before-main/);
  });

  test("a pass named for the run's pass timings keeps its name, and a bad one is refused", () => {
    const p = tslPass(Fn(() => frame(uv()))(), { at: "after-main", name: "crease" });
    expect(p.name).toBe("crease");
    expect(() => FramePass({ ...p, name: "a b" })).toThrow(/name is letters/);
    expect(() => FramePass(p)).not.toThrow();
  });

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
