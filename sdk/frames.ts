// A video's frames as the graphics chip has them: its video part reads one, WebGPU draws on it where it lies, and its video
// part writes it. None is ever copied out. The library that does it is deploy/engine/frames.cpp; without it, or on a chip
// that can't, FFmpeg brings each frame here and takes it back.
import { dlopen, type Pointer, ptr } from "bun:ffi";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, join } from "node:path";
import * as THREE from "three/webgpu";
import { APPLE, DEVICE, encoder } from "./ffmpeg.ts";

const shapes = {
  frames_begin: { args: ["cstring", "cstring"], returns: "i32" },
  frames_wrong: { args: [], returns: "cstring" },
  frames_read: { args: ["cstring", "f64", "cstring", "i32", "i64"], returns: "ptr" },
  frames_next: { args: ["ptr", "ptr"], returns: "ptr" },
  frames_stop: { args: ["ptr"], returns: "void" },
  frames_which: { args: ["ptr"], returns: "f64" },
  frames_enter: { args: ["ptr"], returns: "i32" },
  frames_leave: { args: ["ptr"], returns: "i32" },
  frames_free: { args: ["ptr"], returns: "void" },
  frames_write: {
    args: ["cstring", "i32", "i32", "i32", "cstring", "cstring", "cstring"],
    returns: "ptr",
  },
  frames_empty: { args: ["ptr", "i32", "i32"], returns: "ptr" },
  frames_put: { args: ["ptr", "ptr"], returns: "void" },
  frames_end: { args: ["ptr"], returns: "void" },
  frames_ended: { args: ["ptr"], returns: "i32" },
} as const;
/** Only a Mac's has them. */
const lent = {
  frames_lend: { args: ["ptr", "ptr", "f64"], returns: "i32" },
  frames_back: { args: ["ptr"], returns: "i32" },
  frames_drop: { args: ["ptr"], returns: "void" },
} as const;
const c$ = (s: string) => Buffer.from(`${s}\0`),
  soon = () => new Promise((r) => setImmediate(r));
let c: ReturnType<typeof dlopen<typeof shapes>>["symbols"],
  device: GPUDevice,
  lends: ReturnType<typeof dlopen<typeof lent>>["symbols"] | undefined;

/** Has to come before the chip is asked for: only then can what's shared with its video part be. */
export function begin(): boolean {
  const lib = `frames.${process.platform === "darwin" ? "dylib" : "so"}`,
    at =
      process.env.RAEA_VIDEO_DEVICE !== "" &&
      (process.env.PATH ?? "")
        .split(delimiter)
        .map((d) => join(d, lib))
        .find(existsSync);
  if (!at) return false;
  try {
    c = dlopen(at, shapes).symbols;
    // where the graphics layer is, which has been loaded by now
    const dawn = Object.keys(createRequire(import.meta.url).cache).find((f) =>
      f.endsWith("dawn.node"),
    );
    const fine = !!dawn && !!c.frames_begin(c$(dawn), c$(DEVICE ?? ""));
    if (fine && APPLE) lends = dlopen(at, lent).symbols;
    return fine;
  } catch {
    // made for another FFmpeg than this computer has
    return false;
  }
}

type Planes = [luma: GPUTexture, chroma: GPUTexture];
const planes = (f: Pointer, w: number, h: number, usage: number) =>
  [0, 1].map((p) =>
    device.createTexture({
      label: `frame ${f.toString(16)} ${p}`,
      size: [w >> p, h >> p],
      format: p ? "rg8unorm" : "r8unorm",
      usage,
    }),
  ) as Planes;
const allowed = (yes: number) => {
  if (!yes) throw new Error("the graphics chip wouldn't share a video's frame");
};

/** Whether it does what it says, on one small frame. */
export async function works(on: GPUDevice): Promise<boolean> {
  device = on;
  device.pushErrorScope("validation");
  let f: Pointer | null = null,
    fine = false;
  try {
    f = c.frames_empty(null, 320, 192) as Pointer | null;
    if (f) {
      const e = device.createCommandEncoder();
      const views = planes(f, 320, 192, GPUTextureUsage.RENDER_ATTACHMENT).map((t) =>
        t.createView(),
      );
      allowed(c.frames_enter(f));
      for (const view of views)
        e.beginRenderPass({
          colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
        }).end();
      device.queue.submit([e.finish()]);
      allowed(c.frames_leave(f));
      fine = true;
    }
  } catch {}
  const wrong = await device.popErrorScope();
  await device.queue.onSubmittedWorkDone();
  if (f) c.frames_free(f);
  return fine && !wrong;
}

/** Pictures another of raea's libraries draws where WebGPU can read them (rays/chip.ts), or nothing where they can't be. */
export const surfaces = () =>
  lends && {
    texture: (on: GPUDevice, at: Pointer, size: [number, number], format: GPUTextureFormat) =>
      on.createTexture({
        label: `surface ${at.toString(16)}`,
        size,
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING,
      }),
    /** What's asked of WebGPU until it's back waits until `event` reaches `turn`. */
    lend: (at: Pointer, event: Pointer, turn: number) =>
      allowed(lends!.frames_lend(at, event, turn)),
    back: (at: Pointer) => allowed(lends!.frames_back(at)),
    drop: (at: Pointer) => lends!.frames_drop(at),
  };

/** One frame of a clip, for as long as it's shown. */
export type Held = { textures: [THREE.Texture, THREE.Texture]; enter(): void; leave(): void };
/** A clip's frames from a moment on, as FFmpeg's filters leave them. */
export function read(file: string, from: number, filters: string, [w, h]: number[], frames = -1) {
  const r = c.frames_read(c$(file), from, c$(filters), 6, BigInt(frames))!,
    state = new Int32Array(1),
    made = new Map<number, Held["textures"]>();
  let now: (Held & { f: Pointer }) | undefined,
    // how many the chip isn't done with: the codec has only so many
    busy = 0,
    any = false,
    stopped = false;
  const free = () => {
    const was = now?.f;
    now = undefined;
    if (!was) return;
    busy++;
    device.queue.onSubmittedWorkDone().then(() => {
      c.frames_free(was);
      busy--;
    });
  };
  return {
    async next(): Promise<Held | undefined> {
      let f: Pointer | null = null;
      while (busy > 5) await soon();
      while (!stopped && !(f = c.frames_next(r, ptr(state)) as Pointer | null) && !state[0])
        await soon();
      if (!f) {
        if (!any && !stopped)
          throw new Error(`${file} can't be read from ${from} s: ${c.frames_wrong()}`);
        return;
      }
      any = true;
      free();
      const which = c.frames_which(f);
      if (!made.has(which))
        made.set(
          which,
          planes(f, w, h, GPUTextureUsage.TEXTURE_BINDING).map((t) => {
            const its = new THREE.ExternalTexture(t);
            its.minFilter = its.magFilter = THREE.LinearFilter;
            its.generateMipmaps = false;
            return its;
          }) as unknown as Held["textures"],
        );
      now = {
        f,
        textures: made.get(which)!,
        enter: () => allowed(c.frames_enter(f)),
        leave: () => allowed(c.frames_leave(f)),
      };
      return now;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      free();
      for (const t of made.values()) for (const its of t) its.dispose();
      c.frames_stop(r);
    },
  };
}

const NV12 = /* wgsl */ `
@group(0) @binding(0) var picture: texture_2d<f32>;
@vertex fn all(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1) * 4 - 1, f32(i >> 1) * 4 - 1, 0, 1); }
fn at(p: vec2u) -> vec3f { return textureLoad(picture, p, 0).rgb; }
fn light(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
@fragment fn luma(@builtin(position) p: vec4f) -> @location(0) vec4f { return vec4f((16 + 219 * light(at(vec2u(p.xy)))) / 255); }
@fragment fn chroma(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let o = vec2u(p.xy) * 2; let c = (at(o) + at(o + vec2u(1, 0)) + at(o + vec2u(0, 1)) + at(o + vec2u(1, 1))) / 4;
  return vec4f((128 + 224 * (c.b - light(c)) / 1.8556) / 255, (128 + 224 * (c.r - light(c)) / 1.5748) / 255, 0, 1);
}`;
let passes: GPURenderPipeline[] | undefined;
const empties = new Map<number, GPUTextureView[]>();
/** Whether a video of this size can be written like that. A Mac's chip takes none that's larger, and in a virtual machine
 *  there's no chip to wait for. */
export const writes = (W: number, H: number) =>
  !APPLE
    ? encoder().includes("h264_vaapi")
    : Math.max(W, H) <= 4096 &&
      `${spawnSync("sysctl", ["-n", "kern.hv_vmm_present"]).stdout}`.trim() !== "1";
/** A video being written, in H.264: what's drawn goes on the encoder's own frames. */
export function writer(file: string, W: number, H: number, fps: number, into: string) {
  const by = encoder(true)
      .join(" ")
      .match(/-c:v (\S+)(.*)/)!,
    how = `${by[2]} -bf 0 -b 20M -maxrate 30M -bufsize 40M`
      .trim()
      .replace(/ ?-(\w+) (\S+)/g, " $1=$2")
      .trim(),
    o = c.frames_write(c$(file), W, H, fps, c$(by[1]), c$(how), c$(into));
  if (!passes) {
    const module = device.createShaderModule({ code: NV12 });
    passes = (["r8unorm", "rg8unorm"] as const).map((format, p) =>
      device.createRenderPipeline({
        layout: "auto",
        vertex: { module, entryPoint: "all" },
        fragment: { module, entryPoint: p ? "chroma" : "luma", targets: [{ format }] },
      }),
    );
  }
  let last = Promise.resolve(),
    of: GPUTexture | undefined,
    from: GPUBindGroup[];
  return {
    async frame(source: GPUTexture) {
      let f: Pointer | null;
      // all are on their way to the encoder
      while (!(f = c.frames_empty(o, W, H) as Pointer | null)) await soon();
      const which = c.frames_which(f);
      if (!empties.has(which))
        empties.set(
          which,
          planes(f, W, H, GPUTextureUsage.RENDER_ATTACHMENT).map((t) => t.createView()),
        );
      if (of !== source)
        from = passes!.map((p) =>
          device.createBindGroup({
            layout: p.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: (of = source).createView() }],
          }),
        );
      allowed(c.frames_enter(f));
      const e = device.createCommandEncoder();
      empties.get(which)!.forEach((view, i) => {
        const p = e.beginRenderPass({
          colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }],
        });
        p.setPipeline(passes![i]);
        p.setBindGroup(0, from[i]);
        p.draw(3);
        p.end();
      });
      device.queue.submit([e.finish()]);
      allowed(c.frames_leave(f));
      last = Promise.all([device.queue.onSubmittedWorkDone(), last]).then(() => c.frames_put(o, f));
    },
    async end() {
      await last;
      c.frames_end(o);
      let ended = 0;
      while (!(ended = c.frames_ended(o))) await soon();
      if (ended < 0) throw new Error(`the video could not be written: ${c.frames_wrong()}`);
    },
  };
}
