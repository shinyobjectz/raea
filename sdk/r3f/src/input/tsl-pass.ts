// A frame pass written in three's TSL (renderer plan step 2, ~/.claude/plans/renderer-one-path.md): a node graph for
// a pixel's colour, compiled by three's own WGSLNodeBuilder (tsl.ts, against the stand-in renderer) and handed to
// raea's <FramePass> as its `shade()`, so a project's own lighting, fog or grade pass is real TSL run among raea's
// built-in passes (`at`: "after-main" for the lit HDR frame, "before-tonemap", "after-tonemap").
//
//   <FramePass at="after-main" {...tslPass(Fn(() => frame(uv()).mul(sceneNormal(uv()).y.max(0.2)))())} />
//
// What the graph reads: `uv()` (the pixel's place on the frame, 0 to 1 from the top left), TSL's maths and its
// uniforms (each a FramePass uniform, set again each frame the composition draws), and raea's frame by these nodes:
//   frame(uv)        the frame as drawn so far at uv (linear HDR before tone mapping, display colour after)
//   sceneDepth(uv)   metres from the camera to what was drawn there (1e30 where nothing was): the depth prepass
//   sceneNormal(uv)  the world-space normal there: the normal prepass
//   scenePosition(uv)  the world-space position there, from the depth prepass and the camera
//   passTexture(name, uv)  an earlier pass's own texture (its `out`), read at uv: tslPass(node, { out: { name } })
//                    writes one in place of the frame, so a pass can be split in two (an AO term, then its apply)
// At "before-main" the frame isn't drawn yet: the pass writes a target from depth and normals, and the target
// "ambient_occlusion" is the main pass's own ambient occlusion (its .x the share of ambient light that reaches the
// pixel, 1 open), applied to ambient and indirect light only, in place of SSAO; the target "indirect_light" is its
// indirect diffuse light (rgb the light arriving, alpha 0 for none or 1 plus the openness to the sky), in place of the
// traced preset's, and any later pass reads it with passTexture("indirect_light", uv).
// Either prepass node turns the camera's prepasses on. Anything that needs a mesh (its positions, a varying other
// than uv, a second render of the scene) is refused with the reason, as a material's graph is.
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { float, uv, vec3, vec4, wgslFn } from "three/tsl";
import { nodeStages } from "./tsl";
import { srcOf } from "./texture";
import { surfaceEntry } from "./tsl-scene";
import { Unsupported } from "./tsl-wgsl";

type Node = ReturnType<typeof vec4>;
// a reader's call: the uv as its one named argument (three's wgslFn types take none), and the node its WGSL returns
const reader = <N = Node>(wgsl: string) => wgslFn(wgsl) as unknown as (args: { at: unknown }) => N;
type FramePassAt = "before-main" | "after-main" | "before-tonemap" | "after-tonemap";

// raea's frame reads as TSL nodes: each a WGSL function the builder writes into the pass, calling FramePass's own
const frameFn = reader("fn raea_tsl_frame(at: vec2<f32>) -> vec4<f32> { return frame(at); }");
const depthFn = reader<ReturnType<typeof float>>("fn raea_tsl_depth(at: vec2<f32>) -> f32 { return depth(at); }");
const normalFn = reader<ReturnType<typeof vec3>>("fn raea_tsl_normal(at: vec2<f32>) -> vec3<f32> { return normal(at); }");
const positionFn = reader<ReturnType<typeof vec3>>("fn raea_tsl_position(at: vec2<f32>) -> vec3<f32> { return world_position(at); }");

// one reader per target name, so the builder writes each once
const passFns = new Map<string, ReturnType<typeof reader<Node>>>();

/** an earlier pass's own texture at `at`: the pass that wrote it had `out: { name }` (renderer step 2, G-b) */
export const passTexture = (name: string, at: unknown): Node => {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new TypeError(`passTexture: a pass target's name is letters, digits and _, got ${JSON.stringify(name)}`);
  let f = passFns.get(name);
  if (!f) passFns.set(name, (f = reader(`fn raea_tsl_pass_${name}(at: vec2<f32>) -> vec4<f32> { return textureSampleLevel(tex_${name}, samp_${name}, at, 0.0); }`)));
  return f({ at });
};

/** the frame as drawn so far at `at` */
export const frame = (at: unknown): Node => frameFn({ at });
/** metres from the camera to what was drawn at `at` (1e30 where nothing was); turns the depth prepass on */
export const sceneDepth = (at: unknown) => depthFn({ at });
/** the world-space position of what was drawn at `at` (from the depth and the camera); turns the depth prepass on */
export const scenePosition = (at: unknown) => positionFn({ at });
/** the world-space normal of what was drawn at `at`; turns the normal prepass on */
export const sceneNormal = (at: unknown) => normalFn({ at });

/** what tslPass hands <FramePass>: its WGSL, its uniforms this frame, its prepasses and slot */
export interface TslPass {
  wgsl: string;
  uniforms?: Record<string, number | number[]>;
  prepass?: { depth?: boolean; normal?: boolean };
  at?: FramePassAt;
  /** its name in the run's pass timings (<FramePass name>) */
  name?: string;
  /** its own texture, written in place of the frame (<FramePass out>) */
  out?: { name: string; scale?: number; height?: number; format?: "rgba16float" | "rg16float" | "r16float" | "rgba8unorm" | "rg11b10ufloat" };
  /** the earlier passes' targets it reads (passTexture), as <FramePass textures> */
  textures?: Record<string, string | { pass: string }>;
  /** Automatically requested by sceneRay(). */
  scene?: boolean;
}

// a quad for the builder to compile the graph on: a frame pass has no mesh of its own, and only its uv is read
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
const scene = new THREE.Scene().add(quad);
const camera = new THREE.OrthographicCamera();
const materials = new WeakMap<object, InstanceType<typeof MeshBasicNodeMaterial>>();

// Shader text, read slots and prepass requirements are constant over the life of a graph. Keep the
// finished code alongside Three's compiled material, and read only the values that change each frame.
function prepare(s: ReturnType<typeof nodeStages>, surface: boolean) {
  // its varyings: only the quad's uv, which is the frame's
  const struct = /struct\s+ThreeVaryings\s*\{([^}]*)\}/.exec(s.fragment)?.[1] ?? "";
  const varyings = [...struct.matchAll(/@location\(\s*\d+\s*\)\s*(\w+)\s*:\s*([\w<>]+)/g)].map((v) => ({ name: v[1], type: v[2] }));
  for (const v of varyings) {
    if (!new RegExp(`varyings\\.${v.name}\\s*=\\s*uv\\s*;`).test(s.vertex)) throw new Unsupported(`tslPass: the graph reads ${v.name} from a mesh (a position, a normal, an attribute): a frame pass reads uv(), its uniforms and raea's frame, sceneDepth and sceneNormal`);
  }
  // the uniforms the pass reads (the builder also has the quad's own, its matrices)
  const indices = s.uniforms.flatMap((u, i) => s.fragment.includes(`u_${u.name}(`) ? [i] : []);
  const read = indices.map(i => s.uniforms[i]);
  if (read.length > 16) throw new Unsupported(`tslPass: ${read.length} uniforms, and a frame pass has 16`);
  const big = read.find((u) => u.value.length > 4 || u.array);
  if (big) throw new Unsupported(`tslPass: uniform ${big.name} is a ${big.type}: a frame pass's uniforms are numbers and vectors (up to vec4)`);
  const images = s.textures.filter(({ name }) => s.fragment.includes(`tex_${name}`));
  if (surface) {
    if (/\braea_tsl_(?!surface_)\w+\s*\(/.test(s.fragment)) throw new Unsupported("tslSurface cannot read a frame pass input");
    const wgsl = s.fragment + "\n" + surfaceEntry(varyings.map(v => v.name));
    return { indices, images, shader: { wgsl }, targets: [] };
  }
  if (s.fragment.includes("raea_tsl_surface_")) throw new Unsupported("tslPass cannot read surface inputs");
  const rays = s.fragment.includes("fn raea_tsl_trace");
  const imports = rays ? "import raea_sys_rt::gi::{first_hit, records, normal_of};\n" : "";
  const shade = ["fn shade(in: FullscreenVertexOutput) -> vec4<f32> {", "\tvar v: ThreeVaryings;", ...varyings.map((v) => `\tv.${v.name} = in.uv;`), "\tv.clip = in.position;", "\treturn three_fragment(v, true);", "}"].join("\n");
  const wgsl = `${imports}${s.fragment}\n${shade}\n`;
  const depth = /\braea_tsl_(depth|position)\s*\(/.test(s.fragment.replace(/fn raea_tsl_(depth|position)/g, ""));
  const normal = /\braea_tsl_normal\s*\(/.test(s.fragment.replace(/fn raea_tsl_normal/, ""));
  const targets = [...new Set([...s.fragment.matchAll(/fn raea_tsl_pass_(\w+)\s*\(/g)].map((m) => m[1]))];
  for (const target of targets) {
    if (images.some(x => x.name === target)) throw new Unsupported(`tslPass: target ${target} collides with an image`);
  }
  if (targets.length + images.length > 4) throw new Unsupported("tslPass reads more than four images and targets");
  const shader = {
    wgsl,
    ...(rays ? { scene: true } : {}),
    ...(depth || normal ? { prepass: { ...(depth ? { depth: true } : {}), ...(normal ? { normal: true } : {}) } } : {}),
  };
  return { indices, images, shader, targets };
}

const passes = new WeakMap<object, ReturnType<typeof prepare>>();
const surfaces = new WeakMap<object, ReturnType<typeof prepare>>();

function graph(node: { readonly isNode: boolean }, surface: boolean) {
  if (!node?.isNode) throw new TypeError("tslPass: a TSL node for the pixel's colour (a vec4, or a vec3), e.g. Fn(() => frame(uv()))()");
  let m = materials.get(node);
  if (!m) {
    m = new MeshBasicNodeMaterial();
    // (a vec3 three's builder writes out as vec4(c, 1.0): drawn opaque)
    m.fragmentNode = node as never;
    materials.set(node, m);
  }
  quad.material = m;
  const s = nodeStages(m, { object: quad, scene, camera, time: 0 });
  const cache = surface ? surfaces : passes;
  let program = cache.get(m);
  if (!program) cache.set(m, program = prepare(s, surface));
  const { indices, images, shader, targets } = program;
  const uniforms = indices.length ? Object.fromEntries(indices.map(i => {
    const { name, value } = s.uniforms[i];
    return [name, value.length === 1 ? value[0] : value];
  })) : undefined;
  const textures: Record<string, string> = {};
  for (const { name, texture } of images) {
    const src = srcOf(texture);
    if (!src) throw new Unsupported(`TSL texture ${name} has no image`);
    textures[name] = src;
  }
  return { shader, uniforms, textures, targets };
}

/** A TSL colour graph for <SurfaceShader>. The surface nodes supply the material and world-space attributes. */
export function tslSurface(node: { readonly isNode: boolean }) {
  const { shader, textures, uniforms } = graph(node, true);
  return { wgsl: shader.wgsl, textures, uniforms };
}

/** A TSL node (a vec4 colour, or a vec3 drawn opaque) as <FramePass> props: `<FramePass {...tslPass(node)} />`.
 *  Call it each frame with the same node: its uniforms' values are read each call. */
export function tslPass(node: { readonly isNode: boolean }, opts: { at?: FramePassAt; name?: string; out?: TslPass["out"] } = {}): TslPass {
  const { shader, uniforms, textures: images, targets } = graph(node, false);
  const textures: NonNullable<TslPass["textures"]> = images;
  for (const name of targets) textures[name] = { pass: name };
  return {
    ...shader,
    ...(uniforms ? { uniforms } : {}),
    ...(opts.at ? { at: opts.at } : {}),
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.out ? { out: opts.out } : {}),
    ...(Object.keys(textures).length ? { textures } : {}),
  };
}

/** three's display-chain nodes chainPass reads (tsl-post.ts hands it a PostProcessing's output) */
interface ChainNode {
  isNode?: boolean;
  isPassTextureNode?: boolean;
  isRenderOutputNode?: boolean;
  isPassNode?: boolean;
  textureName?: string;
  uvNode?: unknown;
  colorNode?: unknown;
  passNode?: { _cameraNear?: unknown; _cameraFar?: unknown };
  getChildren?: () => Iterable<ChainNode>;
  setup?: unknown;
  getUpdateBeforeType?: unknown;
  [k: string]: unknown;
}

/** A three PostProcessing chain (its output node) as one raea frame pass, the app's own TSL `Fn`s included: its scene
 *  pass's colour read as raea's frame, its depth as raea's (as three's depth texture value, from the pass camera's near
 *  and far), and its output transform left to raea's tone mapping (the pass runs before it). Refused, with the reason,
 *  where the chain needs what raea doesn't draw into it: another of the pass's targets (an MRT normal, velocity), or a
 *  node that renders something first (bloom's mips, a second scene). */
export function chainPass(out: unknown): TslPass {
  const patched: ChainNode[] = [];
  const seen = new Set<ChainNode>();
  const patch = (n: ChainNode, k: "setup" | "getUpdateBeforeType", f: unknown) => {
    n[k] = f;
    patched.push(n);
  };
  // a texture node writes its own sample whatever its setup returns: built as the stand-in in its place instead
  const instead = (n: ChainNode, make: () => unknown) => {
    let made: { build(b: unknown, o?: unknown): unknown; getNodeType(b: unknown): string } | undefined;
    const it = () => (made ??= make() as never)!;
    patch(n, "setup", () => it());
    n.generate = (b: unknown, o?: unknown) => it().build(b, o);
    n.getNodeType = (b: unknown) => it().getNodeType(b);
  };
  const visit = (n: ChainNode) => {
    if (!n?.isNode || seen.has(n)) return;
    seen.add(n);
    for (const c of n.getChildren?.() ?? []) visit(c);
    if (n.isPassTextureNode) {
      const name = n.textureName ?? "output";
      const at = (n.uvNode as never) ?? uv();
      if (name === "output") instead(n, () => frame(at));
      else if (name === "depth") {
        const near = n.passNode?._cameraNear as never;
        const far = n.passNode?._cameraFar as never;
        // three's depth texture value for raea's metres: far (z - near) / (z (far - near))
        instead(n, () => {
          const z = sceneDepth(at) as unknown as { sub(x: never): { mul(x: never): { div(x: unknown): Node } }; mul(x: unknown): unknown };
          return (z.sub(near).mul(far) as unknown as { div(x: unknown): Node }).div((z.mul((far as unknown as { sub(x: never): unknown }).sub(near)) as unknown));
        });
      } else throw new Unsupported(`chainPass: the pass's "${name}" target isn't drawn by raea (its frame and depth are)`);
    } else if (n.isRenderOutputNode) patch(n, "setup", () => n.colorNode);
    if (n.isPassNode) patch(n, "getUpdateBeforeType", () => "none");
  };
  try {
    visit(out as ChainNode);
    return tslPass(out as Node, { at: "before-tonemap" });
  } finally {
    for (const n of patched) {
      delete n.setup;
      delete n.getUpdateBeforeType;
      delete n.generate;
      delete n.getNodeType;
    }
  }
}
