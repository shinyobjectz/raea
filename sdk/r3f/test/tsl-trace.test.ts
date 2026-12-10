// A lit TSL material compiled a second time, for a tracer (docs/r3f.feature R3F28, src/input/tsl-trace.ts): the
// rewrites that make fragment code legal in compute, and two materials' trace modules (the noise blob, displaced by
// its positionNode; a textured one), each put together with the tracer's prelude as the engine will and validated by
// naga where it's on this machine (trace-materials.ts; dual-fixtures.ts writes the same for tools/bench/dual, which
// draws each material both ways and compares them pixel for pixel).
import { describe, expect, test } from "bun:test";
import { MeshBasicNodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
// untyped: @types/three's chained TSL types make tsc take minutes and gigabytes
const { color, mix, uv } = TSLTyped as unknown as Record<string, any>;
import { standInImages } from "../src/input/texture";
import { computeSafe, traceOf, varyingsOf } from "../src/input/tsl-trace";
import { MATERIALS, drawn, modules } from "./trace-materials";
import { validate } from "./wgsl-contract";

standInImages();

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

  for (const [name, make] of Object.entries(MATERIALS)) {
    test(`${name}: a pre-pass kernel and a surface function, valid WGSL with the tracer's prelude`, async () => {
      const d = drawn(await make());
      expect(d.part.type).toBe("ThreeShaderMaterial");
      const m = modules(d.wgsl!);
      expect(m.prepass).toContain("fn trace_prepass(");
      expect(m.surface).toContain("fn trace_surface(hit: TraceHit) -> ThreeSurface");
      expect(m.surface).not.toMatch(/\btextureSample\s*\(|\bdpd[xy]\s*\(/);
      if (name === "blob") expect(m.prepass).toContain("mx_perlin_noise_float");
      for (const stage of ["prepass", "surface", "vert", "frag"] as const) validate(`${name}.${stage}`, m[stage]);
    });
  }
});
