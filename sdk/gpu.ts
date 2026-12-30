// What Three.js needs of a browser: a GPU, and a canvas that hands out one texture. And the way out: a frame as the two
// planes a video codec takes, or as RGBA for a still.
import gpu from "@kmamal/gpu";
import { begin, works, writes } from "./frames";
const shares = begin();
const { create, renderGPUDeviceToWindow, getWindowCapabilities, ...globals } = gpu as any;
Object.assign(globalThis, globals);
Object.defineProperty(globalThis, "navigator", {
  value: { gpu: create([]), userAgent: "raea" },
  configurable: true,
});
Object.assign(globalThis, {
  self: globalThis,
  window: globalThis,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
});
const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
if (!adapter)
  throw new Error(
    `no graphics chip WebGPU can use${process.env.RAEA_AGENT ? ". A sandbox hides it: ask to run this same line outside yours, by itself, and it's let through. Never render another way instead" : ""}`,
  );
export const chip = adapter.info.description || adapter.info.device;
// the usual most a buffer may be is too little for a 4K frame's rays
const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
export const device = await adapter.requestDevice({
  requiredLimits: { maxBufferSize, maxStorageBufferBindingSize },
  // what cleans followed light is twice as fast with half as long numbers
  requiredFeatures: adapter.features.has("shader-f16") ? ["shader-f16"] : [],
});
/** Whether the chip's video part and WebGPU have a video's frames between them. */
export const inPlace = shares && (await works(device));
/** Whether a film's video is written that way. */
export const straight = ({ width, height }: { width: number; height: number }) =>
  inPlace && writes(width, height);

export function canvas(width: number, height: number) {
  const texture = device.createTexture({
    size: [width, height],
    format: navigator.gpu.getPreferredCanvasFormat(),
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.TEXTURE_BINDING,
  });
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
  const context = {
    canvas: c,
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => texture,
  };
  c.getContext = () => context;
  return c;
}

const NV12 = /* wgsl */ `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> out: array<u32>;
fn at(x: u32, y: u32) -> vec3f { return textureLoad(picture, vec2u(x, y), 0).rgb; }
fn luma(c: vec3f) -> u32 { return u32(round(16 + 219 * dot(c, vec3f(0.2126, 0.7152, 0.0722)))); }
@compute @workgroup_size(8, 8) fn planes(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(picture); let x = id.x * 4; let y = id.y * 2;
  if (x >= size.x || y >= size.y) { return; }
  let row = size.x / 4; var both: array<vec3f, 2>;
  for (var j = 0u; j < 2; j++) {
    var word = 0u;
    for (var i = 0u; i < 4; i++) { let c = at(x + i, y + j); word |= luma(c) << (i * 8); both[i / 2] += c / 4; }
    out[(y + j) * row + id.x] = word;
  }
  var word = 0u;
  for (var i = 0u; i < 2; i++) {
    let c = both[i]; let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
    word |= u32(round(128 + 224 * (c.b - l) / 1.8556)) << (i * 16); word |= u32(round(128 + 224 * (c.r - l) / 1.5748)) << (i * 16 + 8);
  }
  out[size.y * row + id.y * row + id.x] = word;
}`;
/** Hands each frame to `take` in order. The chip works on the next while the last few are still on their way. */
export function video(source: any, take: (planes: Buffer) => Promise<void> | void, deep = 3) {
  const { width, height } = source,
    size = (width * height * 3) / 2,
    module = device.createShaderModule({ code: NV12 });
  const pipeline = device.createComputePipeline({ layout: "auto", compute: { module } });
  const slots = Array.from({ length: deep }, () => {
    const made = device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      }),
      read = device.createBuffer({
        size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: source.getContext().getCurrentTexture().createView() },
        { binding: 1, resource: { buffer: made } },
      ],
    });
    return { made, read, group, free: Promise.resolve() };
  });
  let last = Promise.resolve(),
    n = 0;
  return {
    async frame() {
      const s = slots[n++ % deep];
      await s.free;
      const e = device.createCommandEncoder(),
        p = e.beginComputePass();
      p.setPipeline(pipeline);
      p.setBindGroup(0, s.group);
      p.dispatchWorkgroups(Math.ceil(width / 32), Math.ceil(height / 16));
      p.end();
      e.copyBufferToBuffer(s.made, 0, s.read, 0, size);
      device.queue.submit([e.finish()]);
      const mapped = s.read.mapAsync(GPUMapMode.READ);
      last = s.free = Promise.all([mapped, last]).then(async () => {
        const bytes = Buffer.from(new Uint8Array(s.read.getMappedRange()));
        s.read.unmap();
        await take(bytes);
      });
    },
    done: async () => {
      await last;
      for (const s of slots) for (const b of [s.made, s.read]) b.destroy();
    },
  };
}
/** What's drawn in a box of it, from its left and top to its right and bottom, as the chip has it: blue comes first. It's
 *  taken at once, however late it comes. */
export async function part(source: any, [x, y, r, b]: number[]): Promise<Buffer> {
  const [width, height] = [r - x, b - y],
    row = Math.ceil((width * 4) / 256) * 256,
    texture = source.getContext().getCurrentTexture(),
    read = device.createBuffer({
      size: row * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  const e = device.createCommandEncoder();
  e.copyTextureToBuffer({ texture, origin: [x, y] }, { buffer: read, bytesPerRow: row }, [
    width,
    height,
  ]);
  device.queue.submit([e.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const from = new Uint8Array(read.getMappedRange()),
    to = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    to.set(from.subarray(y * row, y * row + width * 4), y * width * 4);
  read.destroy();
  return to;
}
export async function still(source: any): Promise<Buffer> {
  const dots = await part(source, [0, 0, source.width, source.height]);
  for (let i = 0; i < dots.length; i += 4) {
    [dots[i], dots[i + 2]] = [dots[i + 2], dots[i]];
    dots[i + 3] = 255;
  }
  return dots;
}

/** Shows the canvas in a native window, as large as fits. */
export function screen(source: any, window: any) {
  // play.ts keeps time; waiting for the screen would stop a game whose window is covered
  const modes: string[] = getWindowCapabilities({ device, window }).presentModes,
    to = renderGPUDeviceToWindow({
      device,
      window,
      presentMode: ["mailbox", "immediate", "fifo"].find((m) => modes.includes(m)),
    }),
    made = new Map<string, GPURenderPipeline>(),
    sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const module = device.createShaderModule({
    code: /* wgsl */ `
@group(0) @binding(0) var picture: texture_2d<f32>; @group(0) @binding(1) var smooth_: sampler;
struct V { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn v(@builtin(vertex_index) i: u32) -> V { let p = vec2f(f32(i & 1) * 4 - 1, f32(i >> 1) * 4 - 1); return V(vec4f(p, 0, 1), vec2f(p.x + 1, 1 - p.y) / 2); }
@fragment fn f(in: V) -> @location(0) vec4f { return textureSample(picture, smooth_, in.uv); }`,
  });
  /** Where the picture is in the window, in its pixels. */
  const fit = () => {
    const { pixelWidth: w, pixelHeight: h } = window,
      k = Math.min(w / source.width, h / source.height);
    return { x: (w - source.width * k) / 2, y: (h - source.height * k) / 2, k };
  };
  window.on("resize", () => to.resize());
  return {
    fit,
    show() {
      const texture = to.getCurrentTexture(),
        { x, y, k } = fit(),
        e = device.createCommandEncoder(),
        p = e.beginRenderPass({
          colorAttachments: [
            {
              view: texture.createView(),
              clearValue: [0, 0, 0, 1],
              loadOp: "clear",
              storeOp: "store",
            },
          ],
        });
      const pipeline =
        made.get(texture.format) ??
        made
          .set(
            texture.format,
            device.createRenderPipeline({
              layout: "auto",
              vertex: { module },
              fragment: { module, targets: [{ format: texture.format }] },
            }),
          )
          .get(texture.format)!;
      p.setPipeline(pipeline);
      p.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: source.getContext().getCurrentTexture().createView() },
            { binding: 1, resource: sampler },
          ],
        }),
      );
      p.setViewport(x, y, source.width * k, source.height * k, 0, 1);
      p.draw(3);
      p.end();
      device.queue.submit([e.finish()]);
      to.swap();
    },
  };
}
