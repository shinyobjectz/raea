// A frame pass written in TSL (src/input/tsl-pass.ts): three's builder writes the graph, tslPass wraps it as
// <FramePass>'s shade(), and the module the engine assembles from it (raea-sys-framepass module(): its prelude, the
// uniform accessors, the source, the entry point) is valid WGSL where the checker is on this machine.
import { describe, expect, test } from "bun:test";
import { valid } from "./wgsl-pass";
import { Fn, uv, vec3, vec4, uniform, mix, float, positionWorld, mat4 } from "three/tsl";
import * as THREE from "three";
import { tslPass, frame, sceneDepth, sceneNormal } from "../src";
import { FramePass } from "../../render/src/3d/framepass";

describe("tslPass", () => {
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
