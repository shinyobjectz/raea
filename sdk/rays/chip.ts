// A chip's own ray tracing (deploy/engine/rays/rays.cpp), where that's beside raea's other libraries and the chip has it: by
// Metal on a Mac, and by Vulkan on any other. The Slang here is made into what it runs as raea starts.
import { dlopen, type Pointer, ptr, suffix, toArrayBuffer } from "bun:ffi";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { surfaces } from "../frames";
import { numbers, plan } from "./clean";
import cleans from "./clean.slang" with { type: "text" };
import code from "./rays.slang" with { type: "text" };

const shapes = {
  rays_begin: { args: ["cstring", "cstring"], returns: "i32" },
  rays_wrong: { args: [], returns: "cstring" },
  rays_chip: { args: [], returns: "cstring" },
  rays_put: { args: ["i32", "ptr", "u64"], returns: "void" },
  rays_shapes: { args: ["ptr", "i32"], returns: "i32" },
  rays_trace: { args: ["ptr", "u64", "i32", "i32", "i32"], returns: "i32" },
  rays_done: { args: [], returns: "i32" },
  rays_dots: { args: [], returns: "ptr" },
  rays_cleans: { args: ["cstring"], returns: "i32" },
  rays_anew: { args: [], returns: "void" },
  rays_buffer: { args: ["u64", "ptr"], returns: "i32" },
  rays_step: { args: ["cstring", "ptr", "ptr", "ptr"], returns: "i32" },
  rays_stop: { args: [], returns: "void" },
} as const;
/** Only a Mac's has them (deploy/engine/rays/neural.mm). */
const engine = {
  rays_neural: { args: ["cstring", "ptr", "u64", "cstring"], returns: "i32" },
  rays_room: { args: ["i32", "i32"], returns: "i32" },
  rays_surface: { args: ["i32", "i32"], returns: "ptr" },
  rays_event: { args: [], returns: "ptr" },
  rays_turn: { args: ["i32"], returns: "f64" },
  rays_took: { args: [], returns: "f64" },
  rays_traced: { args: ["i32"], returns: "i32" },
} as const;

/** Frames followed and made clean without leaving the chip until they're pictures. */
export type Whole = {
  /** What does it, beside the chip. */
  with: string;
  /** For each of them, its picture and how far off it is, as WebGPU has them. */
  pictures: [GPUTexture, GPUTexture][];
  /** Starts on one, and leaves it to the chip, unless it takes long. */
  trace(job: Uint32Array, slot: number): Promise<void>;
  /** What's drawn between these waits until it's there. */
  lend(slot: number): void;
  back(slot: number): void;
  end(): void;
};
export type Chip = {
  /** What it's called. */
  name: string;
  put(which: number, what: Float32Array | Uint32Array): void;
  shapes(of: Uint32Array): void;
  /** What each dot of a frame is, as `Dot` in rays.slang has it. */
  trace(job: Uint32Array, w: number, h: number): Promise<ArrayBuffer>;
  /** All of a frame, and not its light alone. */
  whole(device: GPUDevice, w: number, h: number): Whole;
};
let c: Chip | string | undefined;
/** The chip, or why it can't be asked. */
export const chip = (): Chip | string => (c ??= begin());
function begin(): Chip | string {
  if (process.env.RAEA_RAYS === "any") return "RAEA_RAYS is any";
  const at = (process.env.PATH ?? "")
    .split(delimiter)
    .map((d) => join(d, `rays.${suffix}`))
    .find(existsSync);
  if (!at) return `there's no rays.${suffix} beside raea`;
  let lib: ReturnType<typeof dlopen<typeof shapes>>["symbols"];
  try {
    lib = dlopen(at, shapes).symbols;
  } catch (e) {
    return (e as Error).message;
  }
  // software: Mesa's on Linux, slow and there to try the way on a computer without a chip that can
  const by =
      process.env.RAEA_RAYS === "software"
        ? "software"
        : process.platform === "darwin"
          ? "metal"
          : "vulkan",
    text = (s: string) => Buffer.from(`${s}\0`),
    well = (yes: number) => {
      if (yes < 1) throw new Error(`the graphics chip couldn't trace a frame: ${lib.rays_wrong()}`);
    };
  if (!lib.rays_begin(text(`${code}`), text(by))) {
    const why = `${lib.rays_wrong()}`.trim();
    lib.rays_stop();
    return why;
  }
  // it holds the chip, which has to be let go of first
  process.on("exit", () => lib.rays_stop());
  const shaders = `${code}${`${cleans}`.replace('#include "rays.slang"', "")}`,
    /** A frame, and then what's read back of it. */
    traced = async (job: Uint32Array, w: number, h: number, slot: number, size: number) => {
      well(lib.rays_trace(ptr(job), BigInt(job.byteLength), w, h, slot));
      let done = 0;
      while (!(done = lib.rays_done())) await new Promise((r) => setImmediate(r));
      well(done);
      const its = lib.rays_dots() as Pointer | null;
      well(its ? 1 : 0);
      return toArrayBuffer(its as Pointer, 0, size);
    };
  let has: ReturnType<typeof dlopen<typeof engine>>["symbols"] | undefined;
  /** With a Mac's Neural Engine, where it has one: a few are on their way at once, and WebGPU draws them where they lie. */
  const neural = (device: GPUDevice, w: number, h: number): Whole | undefined => {
    const shared = surfaces(),
      net = join(dirname(at), "clean.mlmodelc");
    if (!shared || by !== "metal" || process.env.RAEA_RAYS === "chip" || !existsSync(net)) return;
    if (!has) {
      const its = dlopen(at, engine).symbols,
        { all, first } = numbers(),
        // the two layers that are the graphics chip's
        embeds = all.slice(0, first["enc0.spat_conv"] * 4);
      if (
        !its.rays_neural(
          text(`#define NEURAL\n${shaders}`),
          ptr(embeds),
          BigInt(embeds.byteLength),
          text(net),
        )
      )
        return;
      has = its;
    }
    const c = has;
    if (!c.rays_room(w, h)) return;
    const event = c.rays_event() as Pointer,
      all = [0, 1, 2].map((slot) => [0, 1].map((i) => c.rays_surface(slot, i) as Pointer)),
      pictures = all.map((its) =>
        its.map((s, i) => shared.texture(device, s, [w, h], i ? "rg16float" : "rgba16float")),
      );
    return {
      with: " and Neural Engine",
      pictures: pictures as Whole["pictures"],
      async trace(job, slot) {
        well(c.rays_traced(slot) < 0 ? -1 : 1);
        well(lib.rays_trace(ptr(job), BigInt(job.byteLength), w, h, slot));
        const took = c.rays_took();
        let done = took && took < 60 ? 1 : 0;
        while (!done && !(done = c.rays_traced(slot))) await new Promise((r) => setImmediate(r));
        well(done);
      },
      lend: (slot) => all[slot].forEach((s) => shared.lend(s, event, c.rays_turn(slot))),
      back: (slot) => all[slot].forEach((s) => shared.back(s)),
      end() {
        for (const t of pictures.flat()) t.destroy();
        for (const s of all.flat()) shared.drop(s);
      },
    };
  };
  /** With the chip alone: what it's drawn is read back, and given to WebGPU. */
  const alone = (device: GPUDevice, w: number, h: number): Whole => {
    well(lib.rays_cleans(text(shaders)));
    lib.rays_anew();
    const rows = [(w + 7) & ~7, (w + 15) & ~15],
      buffer = (size: number, what?: ArrayBufferView) =>
        lib.rays_buffer(BigInt(size), what ? ptr(what as Uint8Array) : null),
      // these two are the first, which are what's read back
      [finished, depths] = [buffer(rows[0] * h * 8), buffer(rows[1] * h * 4)];
    plan<number>(
      w,
      h,
      {
        buffer,
        step(pipe, layer, its, groups) {
          const at = new Int32Array(24).fill(-1);
          for (const k in its) at[+k] = its[k];
          well(lib.rays_step(text(pipe), ptr(layer), ptr(at), ptr(Uint32Array.from(groups))));
        },
      },
      // the dots are what's traced
      -2,
      { 22: finished, 23: depths },
    );
    const pictures = (["rgba16float", "rg16float"] as const).map((format) =>
      device.createTexture({
        size: [w, h],
        format,
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
      }),
    ) as [GPUTexture, GPUTexture];
    return {
      with: "",
      pictures: [pictures],
      async trace(job) {
        const its = await traced(job, w, h, -2, (rows[0] * 8 + rows[1] * 4) * h);
        pictures.forEach((texture, i) =>
          device.queue.writeTexture(
            { texture },
            its,
            { offset: i * rows[0] * h * 8, bytesPerRow: rows[i] * (i ? 4 : 8) },
            [w, h],
          ),
        );
      },
      lend() {},
      back() {},
      end() {
        for (const t of pictures) t.destroy();
      },
    };
  };
  return {
    name: `${lib.rays_chip()}`,
    put: (which, what) => lib.rays_put(which, ptr(what), BigInt(what.byteLength)),
    shapes: (of) => well(lib.rays_shapes(ptr(of), of.length / 2)),
    trace: (job, w, h) => traced(job, w, h, -1, w * h * 32),
    whole: (device, w, h) => neural(device, w, h) ?? alone(device, w, h),
  };
}
