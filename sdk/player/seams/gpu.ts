// The browser's GPU, and what a frame is drawn into: a ring of pictures, so the engine can be ahead of what's shown.
import type { VideoSample } from "mediabunny";
import type { Look } from "./clips";
import { done, numbers, page, told } from "./planes";

const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
if (!adapter) throw new Error("this browser has no WebGPU, which this film needs");
export const chip = adapter.info.description || adapter.info.device || adapter.info.vendor;
// the usual most a buffer may be is too little for a 4K frame's rays
const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
export const device = await adapter.requestDevice({
  requiredLimits: { maxBufferSize, maxStorageBufferBindingSize },
});
/** A browser hands its frames over itself. */
export const inPlace = false;
export const straight = () => false;

export type Shot = GPUTexture;
/** A frame, and when the chip was done with it: until then there's nothing to show. */
export type Drawn = { frame: number; texture: GPUTexture; began: number; took?: number };
const shown = document.querySelector("canvas")!,
  format = navigator.gpu.getPreferredCanvasFormat();
let free: GPUTexture[] = [],
  now: GPUTexture | undefined,
  size = [0, 0];

/** What Three.js draws on, as it would on a page's canvas. */
export function canvas(width: number, height: number) {
  const c: any = {
    width,
    height,
    style: {},
    clientWidth: width,
    clientHeight: height,
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getRootNode: () => c,
  };
  const context = { canvas: c, configure() {}, unconfigure() {}, getCurrentTexture: () => now };
  c.getContext = () => context;
  return c;
}
/** The ring for a film of this size, `deep` pictures of it. */
export function ring(width: number, height: number, deep: number) {
  if (size[0] === width && size[1] === height && size[2] === deep) return;
  for (const t of free) t.destroy();
  size = [width, height, deep];
  shown.width = width;
  shown.height = height;
  (shown.getContext("webgpu") as GPUCanvasContext).configure({
    device,
    format,
    alphaMode: "opaque",
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  free = Array.from({ length: deep }, () =>
    device.createTexture({
      size: [width, height],
      format,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.TEXTURE_BINDING,
    }),
  );
}
export const room = () => free.length > 0;
/** Draws a frame into a free picture of the ring. */
export function drawn(frame: number, draw: () => void): Drawn {
  const began = performance.now(),
    d: Drawn = { frame, began, texture: (now = free.pop()!) };
  draw();
  void device.queue.onSubmittedWorkDone().then(() => (d.took = performance.now() - began));
  return d;
}
/** Gives a picture back, once it's been shown or passed over. */
export const back = (d: Drawn) => {
  if (d.texture.width === size[0] && d.texture.height === size[1] && free.length < size[2])
    free.push(d.texture);
  else d.texture.destroy();
};
export function show(d: Drawn) {
  const e = device.createCommandEncoder(),
    to = (shown.getContext("webgpu") as GPUCanvasContext).getCurrentTexture();
  e.copyTextureToTexture({ texture: d.texture }, { texture: to }, [size[0], size[1]]);
  device.queue.submit([e.finish()]);
}
/** A picture's pixels, as RGBA. */
export async function pixels({ texture }: Drawn) {
  const { width, height } = texture,
    row = Math.ceil((width * 4) / 256) * 256,
    read = device.createBuffer({
      size: row * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    }),
    e = device.createCommandEncoder();
  e.copyTextureToBuffer({ texture }, { buffer: read, bytesPerRow: row }, [width, height]);
  device.queue.submit([e.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const from = new Uint8Array(read.getMappedRange()),
    to = new Uint8ClampedArray(width * height * 4),
    [r, b] = format === "bgra8unorm" ? [2, 0] : [0, 2];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * row + x * 4,
        o = (y * width + x) * 4;
      to[o] = from[i + r];
      to[o + 1] = from[i + 1];
      to[o + 2] = from[i + b];
      to[o + 3] = 255;
    }
  read.destroy();
  return new ImageData(to, width, height);
}

/** One part of a decoded picture, small enough: more than one look at it for each pixel where it shrinks. */
const DEVELOP = /* wgsl */ `
struct To { part: vec4f, across: vec4f, tint: vec4f, corner: vec2f, looks: vec2f, light: vec2f, made: f32 }
@group(0) @binding(0) var one: texture_2d<f32>; @group(0) @binding(1) var two: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler; @group(0) @binding(3) var<uniform> to: To;
struct V { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn v(@builtin(vertex_index) i: u32) -> V { let p = vec2f(f32(i & 1) * 4 - 1, f32(i >> 1) * 4 - 1); return V(vec4f(p, 0, 1), vec2f(p.x + 1, 1 - p.y) / 2); }
@fragment fn f(in: V) -> @location(0) vec4f {
  let step = vec2f(length(dpdx(in.uv)), length(dpdy(in.uv))); var a = vec3f(0); var b = vec2f(0);
  for (var y = 0.0; y < to.looks.y; y += 1) { for (var x = 0.0; x < to.looks.x; x += 1) {
    let on = to.part.xy + to.part.zw * (in.uv + step * ((vec2f(x, y) + 0.5) / to.looks - 0.5));
    let at = to.corner + on.x * to.across.xy + on.y * to.across.zw;
    a += textureSampleLevel(one, smooth_, at, 0).rgb; b += textureSampleLevel(two, smooth_, at, 0).rg;
  } }
  a /= to.looks.x * to.looks.y;
  if (to.made > 0) { return vec4f(a, 1); }
  let c = b / (to.looks.x * to.looks.y) - 128.0 / 255; let l = (a.r - to.light.x) * to.light.y;
  return vec4f(l + c.y * to.tint.x, l + dot(c, to.tint.yz), l + c.x * to.tint.w, 1);
}`;
const module = device.createShaderModule({ code: DEVELOP }),
  develop = device.createRenderPipeline({
    layout: "auto",
    vertex: { module },
    fragment: { module, targets: [{ format: "rgba8unorm" }] },
  }),
  sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
const spare = new Map<string, GPUTexture[]>();
export const blank = ([w, h]: [number, number], format: GPUTextureFormat = "rgba8unorm") =>
  spare.get(`${w} ${h} ${format}`)?.pop() ??
  device.createTexture({
    size: [w, h],
    format,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.COPY_DST,
  });
export function give(t: Shot) {
  const key = `${t.width} ${t.height} ${t.format}`,
    kept = spare.get(key) ?? spare.set(key, []).get(key)!;
  if (kept.length < 12) kept.push(t);
  else t.destroy();
}

const settings = device.createBuffer({
  size: 80,
  usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
/** A decoded picture as a texture of its own: a decoder has only so many to give. */
export async function taken(s: VideoSample, look: Look): Promise<Shot> {
  const frame = s.toVideoFrame(),
    n = await numbers(frame, s, look),
    { part, across, tint, corner, looks, light } = told(s, look, frame, n),
    [w, h] = n ? [n.width, n.height] : [frame.displayWidth, frame.displayHeight],
    films = n
      ? [blank([w, h], "r8unorm"), blank([(w + 1) >> 1, (h + 1) >> 1], "rg8unorm")]
      : [blank([w, h])];
  if (n) {
    films.forEach((texture, i) => {
      const { offset, stride: bytesPerRow } = n.planes[i];
      device.queue.writeTexture({ texture }, n.data, { offset, bytesPerRow }, [
        texture.width,
        texture.height,
      ]);
    });
    done(n);
  } else
    device.queue.copyExternalImageToTexture({ source: page(frame) }, { texture: films[0] }, [w, h]);
  frame.close();
  device.queue.writeBuffer(
    settings,
    0,
    new Float32Array([...part, ...across, ...tint, ...corner, ...looks, ...light, n ? 0 : 1, 0]),
  );
  const texture = blank(look.size),
    e = device.createCommandEncoder(),
    p = e.beginRenderPass({
      colorAttachments: [{ view: texture.createView(), loadOp: "clear", storeOp: "store" }],
    });
  p.setPipeline(develop);
  p.setBindGroup(
    0,
    device.createBindGroup({
      layout: develop.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: films[0].createView() },
        { binding: 1, resource: films.at(-1)!.createView() },
        { binding: 2, resource: sampler },
        { binding: 3, resource: { buffer: settings } },
      ],
    }),
  );
  p.draw(3);
  p.end();
  device.queue.submit([e.finish()]);
  films.forEach(give);
  return texture;
}
/** Shows one texture in another's place. */
export function copy(from: Shot, to: Shot) {
  const e = device.createCommandEncoder();
  e.copyTextureToTexture({ texture: from }, { texture: to }, [to.width, to.height]);
  device.queue.submit([e.finish()]);
}
