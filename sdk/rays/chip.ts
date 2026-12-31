// A chip's own ray tracing (deploy/engine/rays/rays.cpp), where that's beside raea's other libraries and the chip has it: by
// Metal on a Mac, and by Vulkan on any other. The Slang here is made into what it runs as raea starts.
import { dlopen, type Pointer, ptr, suffix, toArrayBuffer } from "bun:ffi";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import code from "./rays.slang" with { type: "text" };

const shapes = {
  rays_begin: { args: ["cstring", "cstring"], returns: "i32" },
  rays_wrong: { args: [], returns: "cstring" },
  rays_chip: { args: [], returns: "cstring" },
  rays_put: { args: ["i32", "ptr", "u64"], returns: "void" },
  rays_shapes: { args: ["ptr", "i32"], returns: "i32" },
  rays_trace: { args: ["ptr", "u64", "i32", "i32"], returns: "i32" },
  rays_done: { args: [], returns: "i32" },
  rays_dots: { args: [], returns: "ptr" },
  rays_stop: { args: [], returns: "void" },
} as const;

export type Chip = {
  /** What it's called. */
  name: string;
  put(which: number, what: Float32Array | Uint32Array): void;
  shapes(of: Uint32Array): void;
  /** What each dot of a frame is, as `Dot` in rays.slang has it. */
  trace(job: Uint32Array, w: number, h: number): Promise<ArrayBuffer>;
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
  return {
    name: `${lib.rays_chip()}`,
    put: (which, what) => lib.rays_put(which, ptr(what), BigInt(what.byteLength)),
    shapes: (of) => well(lib.rays_shapes(ptr(of), of.length / 2)),
    async trace(job, w, h) {
      well(lib.rays_trace(ptr(job), BigInt(job.byteLength), w, h));
      let done = 0;
      while (!(done = lib.rays_done())) await new Promise((r) => setImmediate(r));
      well(done);
      const dots = lib.rays_dots() as Pointer | null;
      well(dots ? 1 : 0);
      return toArrayBuffer(dots as Pointer, 0, w * h * 32);
    },
  };
}
