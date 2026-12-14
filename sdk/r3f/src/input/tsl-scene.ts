// Native inputs for three/tsl. Only the bindings live here. The caller builds all shading with Three's nodes.
import type { Node } from "three/webgpu";
import { wgslFn } from "three/tsl";

type Point = Node<"vec3">;
type Color = Node<"vec4">;

// The ray scene is already bound by FramePass. A single query yields four lanes of data carried together
// as a matrix so Three can type every access. A miss must not read a material record or evaluate normal_of.
const trace = wgslFn(`fn raea_tsl_trace(origin: vec3<f32>, direction: vec3<f32>) -> mat4x4<f32> {
  let hit = first_hit(origin, direction);
  if (hit.t < 0.0) {
    return mat4x4<f32>(vec4<f32>(0.0, 0.0, 0.0, hit.t), vec4<f32>(0.0), vec4<f32>(0.0), vec4<f32>(0.0));
  }
  let rec = records[hit.rec];
  return mat4x4<f32>(vec4<f32>(normal_of(origin, direction, hit), hit.t), rec.albedo, rec.emission,
                      vec4<f32>(origin + direction * hit.t, 1.0));
}`);

/** Call inside a TSL Fn. Supply a unit direction in world space. Distance is negative on a miss. */
export function sceneRay(origin: Point, direction: Point) {
  // Three supports matrix column indexing, though its declarations only describe arrays.
  const lanes = (trace({ origin, direction }) as Node<"mat4">).toVar();
  const h = lanes as typeof lanes & { element(column: number): Color };
  const geometry = h.element(0), material = h.element(1), light = h.element(2);
  return {
    distance: geometry.w, normal: geometry.xyz, position: h.element(3).xyz,
    albedo: material.xyz, roughness: material.w, emission: light.xyz, f0: light.w,
  };
}

const eye = wgslFn("fn raea_tsl_eye() -> vec3<f32> { return raea_pass.world_from_view[3].xyz; }");
const transform = wgslFn("fn raea_tsl_direction(d: vec3<f32>) -> vec3<f32> { return (raea_pass.world_from_view * vec4<f32>(d, 0.0)).xyz; }");

/** The frame camera's world position and its rotation of a view-space direction to world space. */
export const sceneEye = () => eye() as Point;
export const sceneDirection = (d: Point) => transform({ d }) as Point;

// A StandardMaterial's values at this fragment. The lit hook below supplies them before running the graph.
export const surface = {
  position: wgslFn("fn raea_tsl_surface_position() -> vec3<f32> { return raea_position; }")() as Point,
  normal: wgslFn("fn raea_tsl_surface_normal() -> vec3<f32> { return raea_normal_world; }")() as Point,
  view: wgslFn("fn raea_tsl_surface_view() -> vec3<f32> { return raea_view_dir; }")() as Point,
  baseColor: wgslFn("fn raea_tsl_surface_base() -> vec4<f32> { return raea_base; }")() as Color,
  color: wgslFn("fn raea_tsl_surface_color() -> vec4<f32> { return raea_color; }")() as Color,
};

export function surfaceEntry(uvs: string[]) {
  return `var<private> raea_position: vec3<f32>;
var<private> raea_normal_world: vec3<f32>;
var<private> raea_view_dir: vec3<f32>;
var<private> raea_base: vec4<f32>;
var<private> raea_color: vec4<f32>;
fn lit(in: VertexOutput, pbr: PbrInput, color: vec4<f32>) -> vec4<f32> {
    raea_position = in.world_position.xyz;
    raea_normal_world = pbr.N;
    raea_view_dir = pbr.V;
    raea_base = pbr.material.base_color;
    raea_color = color;
    var v: ThreeVaryings;
    ${uvs.map(name => `v.${name} = in.uv;`).join("\n    ")}
    v.clip = in.position;
    return three_fragment(v, true);
}`;
}
