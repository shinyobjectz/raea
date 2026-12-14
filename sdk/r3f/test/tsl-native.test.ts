import { describe, expect, test } from "bun:test";
import { Fn, float, globalId, ivec2, normalize, storage, texture, textureStore, uniform, uv, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, StorageTexture } from "three/webgpu";
import { frame, passTexture, sceneDirection, sceneEye, sceneRay, surface, tslCompute, tslPass, tslStorageTexture, tslSurface } from "../src";
import { Compute } from "../../render/src/3d/compute";
import { FramePass } from "../../render/src/3d/framepass";
import { SurfaceShader } from "../../render/src/3d/materials";
import { valid } from "./wgsl-pass";

describe("TSL in native React components", () => {
  test("one image from a compute feeds a surface and a frame pass with a second target", () => {
    const image = tslStorageTexture("pattern", 32, 16);
    const values = storage(new StorageBufferAttribute(new Float32Array([1, 2]), 1), "float", 2).toReadOnly();
    const gain = uniform(0.4);
    const kernel = Fn(() => {
      const v = values.element(globalId.x.mod(2));
      textureStore(image, ivec2(globalId.xy), vec4(v, gain, 0, 1)).toWriteOnly();
    })().computeKernel([8, 8, 1]);
    const compute = tslCompute(kernel, [4, 2]);
    expect(compute.workgroups).toEqual([4, 2, 1]);
    expect(Object.values(compute.buffers)).toEqual([[1, 2]]);
    expect(Object.values(compute.images)).toEqual(["render:pattern:32x16"]);
    expect(Object.values(compute.uniforms)).toEqual([0.4]);
    expect(compute.wgsl).toContain("textureStore(");
    expect(compute.wgsl).not.toMatch(/@binding|\.value\[|object\.nodeUniform/);
    expect(() => Compute(compute)).not.toThrow();
    gain.value = 0.7;
    const next = tslCompute(kernel, [1, 2]);
    expect(next.wgsl).toBe(compute.wgsl);
    expect(next.workgroups).toEqual([1, 2, 1]);
    expect(Object.values(next.uniforms)).toEqual([0.7]);

    const sample = texture(image).sample(uv()).level(float(0));
    const lit = tslSurface(Fn(() => surface.baseColor.mul(sample).add(surface.color.mul(gain)))());
    expect(Object.values(lit.textures)).toEqual(["render:pattern:32x16"]);
    expect(lit.wgsl).toContain("fn lit(");
    expect(lit.wgsl).toContain("in.uv");
    expect(() => SurfaceShader(lit)).not.toThrow();
    const pass = tslPass(Fn(() => sample.mul(passTexture("mask", uv())))());
    expect(Object.values(pass.textures ?? {})).toContain("render:pattern:32x16");
    expect(pass.textures?.mask).toEqual({ pass: "mask" });
    expect(() => FramePass(pass)).not.toThrow();
    valid(pass);
  });

  test("compute(count) preserves Three's integer bounds check", () => {
    const img = tslStorageTexture("strip", 65, 1);
    const write = Fn(() => { textureStore(img, ivec2(globalId.xy), vec4(1)).toWriteOnly(); })();
    const p = tslCompute(write.compute(65, [64]));
    expect(p.workgroups).toEqual([2, 1, 1]);
    expect(p.wgsl).toContain("instanceIndex >= u32(u_");
    expect(Object.values(p.uniforms)).toContain(65);
  });

  test("one scene query yields all fields, with a miss guarded before material reads", () => {
    const ray = Fn(() => {
      const hit = sceneRay(sceneEye(), sceneDirection(normalize(vec3(uv(), -1))));
      return vec4(hit.normal.add(hit.albedo).add(hit.position).add(hit.emission), hit.distance.add(hit.roughness).add(hit.f0));
    })();
    const p = tslPass(ray, { at: "after-main" });
    expect(p.scene).toBe(true);
    expect(p.prepass).toBeUndefined();
    expect(p.wgsl.match(/raea_tsl_trace\s*\(/g)).toHaveLength(2); // declaration and one call
    expect(p.wgsl).toMatch(/if \(hit\.t < 0\.0\)[^]*return [^]*records\[hit.rec\]/);
    expect(() => FramePass(p)).not.toThrow();
    const camera = tslPass(Fn(() => vec4(sceneEye(), 1))());
    expect(camera.scene).toBeUndefined();
    expect(camera.wgsl).not.toContain("first_hit");
  });

  test("a surface can read world inputs and each graph rejects the other's inputs", () => {
    const lit = tslSurface(Fn(() => surface.position.add(surface.normal.mul(surface.view)))());
    expect(lit.wgsl).toContain("in.world_position.xyz");
    expect(() => tslSurface(frame(uv()))).toThrow(/frame pass/);
    expect(() => tslPass(surface.color)).toThrow(/surface/);
  });

  test("unnamed and duplicate outputs fail before dispatch", () => {
    expect(() => tslStorageTexture("a:b", 4, 4)).toThrow();
    expect(() => tslStorageTexture("a", 0, 4)).toThrow();
    const write = (a: StorageTexture, b: StorageTexture) => Fn(() => {
      textureStore(a, ivec2(globalId.xy), vec4(1)).toWriteOnly();
      textureStore(b, ivec2(globalId.xy), vec4(0)).toWriteOnly();
    })().computeKernel([4, 4, 1]);
    const named = tslStorageTexture("a", 4, 4);
    expect(() => tslCompute(write(new StorageTexture(4, 4), named), [1])).toThrow(/named/);
    expect(() => tslCompute(write(tslStorageTexture("a", 4, 4), named), [1])).toThrow(/twice/);
  });
});
