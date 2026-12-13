// <FramePass>: a shader over the frame (docs/shaders.feature SH6), from its source here or a file as written (FC2d).
import { assetPath, node3d, samplerSpec, shaderDefs, surfaceShader, type SamplerSpec, type ShaderDefs, type StorageValue } from "./all";

/** A shader over the whole frame (raea-sys-framepass, docs/shaders.feature SH6). Its source defines
 *   fn shade(in: FullscreenVertexOutput) -> vec4<f32>
 * (or its own @fragment) and reads frame(uv), u_NAME(), tex_NAME / samp_NAME, and with `prepass` depth(uv) (metres
 * from the camera, 1e30 where nothing was drawn) and normal(uv) (world space). */
export interface FramePassProps {
  /** a shader file compiled as written, staticFile("shaders/x.wesl") (docs/control.feature FC2d), in place of wesl: its
   * `@group(0)` bindings its own, as custom_post_processing's pipeline binds them: each texture_2d<f32> the frame (the
   * one `frame` names) or an image of `textures`, each sampler Bevy's default (nearest) or `samplers`' one, each
   * var<uniform> its value in `uniforms` (which may change frame by frame) */
  file?: string;
  /** a file's texture that reads the frame as drawn so far */
  frame?: string;
  /** a file's fragment entry point ("fragment" by default) */
  entry?: string;
  /** a file's samplers by name */
  samplers?: Record<string, SamplerSpec>;
  /** the source in WESL (a superset of WGSL) */
  wesl?: string;
  /** the same in plain WGSL */
  wgsl?: string;
  /** up to 16, as a surface shader's (a file's: each var<uniform>, a struct's { field: value }); each frame's own, so
   * a camera's matrices, a time or a frame index handed in move through a render (each keeps its first frame's type) */
  uniforms?: Record<string, number | number[] | string | StorageValue>;
  /** up to 4, as a surface shader's, each read with its own sampler; the first frame's for the whole render (pick a
   * layer of a texture array with a uniform to change what's read frame by frame) */
  textures?: Record<string, string | Record<string, unknown>>;
  /** shader defs, as a surface shader's */
  defs?: ShaderDefs;
  /** where the pass runs among raea's built-in passes: "before-main" (after the depth and normal prepasses, before the
   *  main pass: no frame yet, so the pass writes a target, `out`; the target "ambient_occlusion" is the main pass's
   *  ambient occlusion, which darkens only ambient and indirect light, in place of SSAO; the target "indirect_light"
   *  (rgba16float, the camera's size) is its indirect diffuse light: rgb the light arriving, alpha 0 for none there or 1
   *  plus how open the surface is to the sky, in place of the traced preset's, which any later pass reads as
   *  `{ pass: "indirect_light" }`), "after-tonemap" (display colours; the default),
   *  "before-tonemap" (the HDR frame, after bloom), or "after-main" (the lit HDR frame straight after the main pass,
   *  before TAA, motion blur and bloom: a project's own lighting, fog or GI composite, which they then filter) */
  at?: FramePassAt;
  /** the camera's depth and normal prepasses, for depth(uv) and normal(uv) (turns its multisampling off) */
  prepass?: boolean | { depth?: boolean; normal?: boolean };
  /** it traces raea's scene and reads its radiance cache, as the traced preset does: its source imports
   *  raea_sys_rt::gi's first_hit, hit_light, normal_of, irradiance_at, sky_radiance and cosine, and records (what a hit's surface is),
   *  and raea_sys_rt::cache's find and radiance; hardware rays where the GPU has them, else raea's own. The scene is
   *  traced while a camera is traced (`<Camera3d traced>`); without one the pass is left out, said once. */
  scene?: boolean;
  /** its name in the run's pass timings, `raea/pass/NAME` beside raea's built-in passes (RAEA_STATS=bevy_passes, the
   * light check's passes_ms); by default its slot and place there, "after_main_1" */
  name?: string;
  /** an inline pass's own texture, written in place of the frame (which it leaves as it stands): drawn at the camera's
   * size times `scale` (1 by default), or `height` pixels tall at its aspect, in `format` ("rgba16float" by default; "rg16float", "r16float", "rgba8unorm", "rg11b10ufloat").
   * A later pass reads it among its textures as `{ pass: NAME }` (tex_NAME, samp_NAME): an AO term at half size, a
   * blur's two halves, a bloom chain */
  out?: FramePassOut;
}

/** A frame pass's own texture (raea-sys-framepass Out) */
export interface FramePassOut {
  name: string;
  scale?: number;
  /** pixels tall at the camera's aspect, in place of `scale`: a bloom level, whose reach doesn't change with the frame's size */
  height?: number;
  format?: "rgba16float" | "rg16float" | "r16float" | "rgba8unorm" | "rg11b10ufloat";
}
function checkOut(out: unknown) {
  if (out === undefined) return;
  const o = out as FramePassOut;
  if (typeof o !== "object" || o === null || typeof o.name !== "string" || !/^[A-Za-z0-9_]+$/.test(o.name)) throw new TypeError(`FramePass: out is { name, scale, format }, its name letters, digits and _, got ${JSON.stringify(out)}`);
  if (o.scale !== undefined && !(typeof o.scale === "number" && o.scale > 0 && o.scale <= 4)) throw new TypeError(`FramePass: out's scale is a number over 0 and at most 4, got ${JSON.stringify(o.scale)}`);
  if (o.height !== undefined && (o.scale !== undefined || !(Number.isInteger(o.height) && o.height >= 1 && o.height <= 8192))) throw new TypeError(`FramePass: out's height is a whole number of pixels from 1 to 8192, in place of its scale, got ${JSON.stringify(out)}`);
  if (o.format !== undefined && !["rgba16float", "rg16float", "r16float", "rgba8unorm", "rg11b10ufloat"].includes(o.format)) throw new TypeError(`FramePass: out's format is "rgba16float", "rg16float", "r16float", "rgba8unorm" or "rg11b10ufloat", got ${JSON.stringify(o.format)}`);
}

/** A frame pass's slot (raea-sys-framepass At) */
export type FramePassAt = "before-main" | "after-main" | "before-tonemap" | "after-tonemap";
const SLOTS: FramePassAt[] = ["before-main", "after-main", "before-tonemap", "after-tonemap"];
function checkName(name: unknown) {
  if (name !== undefined && (typeof name !== "string" || !/^[A-Za-z0-9_-]+$/.test(name))) throw new TypeError(`FramePass: name is letters, digits, _ and -, got ${JSON.stringify(name)}`);
}
function checkAt(at: unknown) {
  if (at !== undefined && !SLOTS.includes(at as FramePassAt)) throw new TypeError(`FramePass: at is ${SLOTS.map((s) => `"${s}"`).join(", ")}, got ${JSON.stringify(at)}`);
}

const PASS_HOOK = /(^|[^A-Za-z0-9_])fn\s+shade\s*\(|@fragment/;

/** A full-screen pass over the scene camera's frame, beside the camera; several run in the order written. With a
 * frame <Look> they run on its cells, before the look's composite.
 * @bevy raea_sys_framepass::FramePasses */
export function FramePass(props: FramePassProps) {
  if (props.file !== undefined) return written(props);
  const { at, prepass, name, out, scene, ...sh } = props;
  if (scene !== undefined && typeof scene !== "boolean") throw new TypeError(`FramePass: scene is true or false, got ${JSON.stringify(scene)}`);
  checkAt(at);
  checkName(name);
  checkOut(out);
  // its textures that are earlier passes' targets go to the engine as they are, not as images
  const passTextures = Object.fromEntries(Object.entries(sh.textures ?? {}).filter(([, v]) => typeof v === "object" && v !== null && typeof (v as { pass?: unknown }).pass === "string"));
  if (Object.keys(passTextures).length) sh.textures = Object.fromEntries(Object.entries(sh.textures ?? {}).filter(([k]) => !(k in passTextures)));
  if (prepass !== undefined && typeof prepass !== "boolean" && (typeof prepass !== "object" || prepass === null || Object.keys(prepass).some((k) => k !== "depth" && k !== "normal"))) throw new TypeError("FramePass: prepass is true or { depth, normal }");
  const spec = surfaceShader("FramePass", sh as Parameters<typeof surfaceShader>[1], PASS_HOOK, "fn shade(in: FullscreenVertexOutput) -> vec4<f32>, or its own @fragment");
  // its uniforms also as their own prop, keyed frame by frame (the spec is the first frame's)
  return node3d("FramePass", { shader: { ...spec, ...(at ? { at } : {}), ...(prepass !== undefined ? { prepass } : {}), ...(scene ? { scene } : {}), ...(name ? { name } : {}), ...(out ? { out } : {}), ...(Object.keys(passTextures).length ? { textures: { ...(spec.textures ?? {}), ...passTextures } } : {}) }, uniforms: JSON.stringify(spec.uniforms ?? {}) });
}

/** A pass as written (raea-sys-framepass written.rs): its file, the texture that reads the frame, its images,
 * samplers and uniforms; its uniforms also as their own prop, keyed frame by frame. */
function written(p: FramePassProps) {
  const { file, frame, entry, textures = {}, samplers = {}, uniforms = {}, defs, at, name } = p;
  if (typeof file !== "string" || !file) throw new TypeError(`FramePass: file is a shader file, staticFile("shaders/x.wesl"), got ${JSON.stringify(file)}`);
  if (p.wesl !== undefined || p.wgsl !== undefined || p.prepass !== undefined || p.out !== undefined || p.scene !== undefined) throw new TypeError("FramePass: a file is its own source and bindings, and writes the frame: no wesl, wgsl, prepass, out or scene beside it");
  if (frame !== undefined && (typeof frame !== "string" || !frame)) throw new TypeError(`FramePass: frame names the file's texture that reads the frame, got ${JSON.stringify(frame)}`);
  checkAt(at);
  checkName(name);
  for (const [k, s] of Object.entries(samplers)) samplerSpec(`FramePass: sampler ${k}`, s);
  const shader = { file: assetPath(file), textures, samplers, uniforms, ...(frame ? { frame } : {}), ...(entry ? { entry } : {}), ...(at ? { at } : {}), ...(name ? { name } : {}), ...(defs !== undefined ? { defs: shaderDefs("FramePass", defs) } : {}) };
  return node3d("FramePass", { shader, uniforms: JSON.stringify(uniforms) });
}
