// The network that makes followed light clean (clean.slang): its layers, its numbers, and the memory they take turns with.
import { readFileSync } from "node:fs";
import { device } from "../gpu";
import { resolve } from "../path";
import tza from "./clean.tza" with { type: "file" };
import code from "./clean.wgsl" with { type: "text" };
import { entries } from "./entries";

/** The sizes the network goes down through and back up again: how many numbers a dot has in each, and how many more while it's
 *  thought over. What's read on the way up is the size below with what this size had on the way down. */
const DOWN: [name: string, gives: number][] = [
    ["enc0", 96],
    ["enc1", 96],
    ["enc2", 128],
    ["enc3", 128],
  ],
  UP: [name: string, gives: number][] = [
    ["dec3", 96],
    ["dec2", 96],
    ["dec1", 128],
    ["dec0", 128],
  ],
  /** Dots in one go, and how many past a tile's edge it has to see. */
  MOST = 2 ** 21,
  EDGE = 96,
  whole = (n: number) => Math.ceil(n / 32) * 32;

/** The numbers in clean.tza (Open Image Denoise's core/tza.cpp), as clean.slang reads them: for sixteen it gives, what's
 *  added to them, then for every sixteen it reads and each of its dots, what each of the sixteen is times. */
export function numbers() {
  const file = readFileSync(resolve(import.meta.dir, tza)),
    found: Record<string, [dims: number[], values: ArrayLike<number>]> = {},
    kinds = { f: Float32Array, h: Float16Array, b: Int8Array } as const;
  let o = Number(file.readBigUInt64LE(4)) + 4;
  for (let left = file.readUInt32LE(o - 4); left--; ) {
    const long = file.readUInt16LE(o),
      name = file.toString("utf8", o + 2, (o += 2 + long)),
      many = file[o++],
      dims = Array.from({ length: many }, (_, i) => file.readUInt32LE(o + i * 4)),
      kind = kinds[String.fromCharCode(file[(o += many * 5)]) as keyof typeof kinds],
      packed = file[o + 1] > 0,
      at = Number(file.readBigUInt64LE(o + 2)),
      data = file.subarray(at, at + Number(file.readBigUInt64LE(o + 10))),
      plain = Uint8Array.from(packed ? Bun.zstdDecompressSync(data) : data);
    o += 18;
    found[name] = [dims, new kind(plain.buffer)];
  }
  const all: number[] = [],
    first: Record<string, number> = {};
  for (const [name, [[gives, reads, side], times]] of Object.entries(found)) {
    if (!name.endsWith(".weight")) continue;
    const layer = name.slice(0, -7),
      plus = found[`${layer}.bias`][1],
      scale = found[`${layer}.scale`]?.[1],
      dots = side * side,
      wide = layer.startsWith("embed"),
      group = wide ? gives : 16,
      // an answer is in thirty-seconds
      less = layer.endsWith("fe_conv") ? 1 / 32 : 1,
      one = (to: number, from: number, dot: number) =>
        to < gives && from < reads
          ? times[(to * reads + from) * dots + dot] * (scale?.[to] ?? 1) * less
          : 0;
    first[layer] = all.length / 4;
    for (let g = 0; g < gives; g += group) {
      for (let i = 0; i < group; i++) all.push((plus[g + i] ?? 0) * less);
      if (wide)
        for (let h = 0; h < group; h += 4)
          for (let r = 0; r < 4 * Math.ceil(reads / 4); r++)
            for (let i = 0; i < 4; i++) all.push(one(h + i, r, 0));
      else
        for (let r = 0; r < reads; r += 16)
          for (let dot = 0; dot < dots; dot++)
            for (let c = 0; c < 16; c++)
              for (let i = 0; i < 16; i++) all.push(one(g + i, r + c, dot));
    }
  }
  return {
    // WebGPU takes no numbers of this length as they are
    all: new Uint16Array(new Float16Array(all).buffer),
    first,
    kept: (layer: string) => found[`${layer}.residual_scale`]?.[1][0] ?? 0,
  };
}

/** Where tiles begin along one side, each as long as `long`. */
const along = (size: number, many: number) => {
  const long = many === 1 ? whole(size) : whole((size - 2 * EDGE) / many + 2 * EDGE);
  return Array.from({ length: many }, (_, i) => {
    const at = i * (long - 2 * EDGE);
    return { long, at, from: i ? at + EDGE : 0, to: i === many - 1 ? size : at + long - EDGE };
  });
};

/** Whoever runs it: WebGPU here, or a chip's own way (chip.ts). */
export type Runner<B> = {
  buffer(size: number, what?: ArrayBufferView<ArrayBuffer>): B;
  /** One of clean.slang's, with what's bound to it by number, and how many groups of it. */
  step(
    pipe: string,
    layer: Uint32Array<ArrayBuffer>,
    all: Record<number, B>,
    groups: number[],
  ): void;
};
/** Has everything run, in turn, that makes the light in `dots` clean, into what's in `out`. */
export function plan<B>(W: number, H: number, run: Runner<B>, dots: B, out: Record<number, B>) {
  const { all, first, kept } = numbers(),
    network = run.buffer(all.byteLength, all),
    exposure = run.buffer(4 + Math.ceil(W / 16) * Math.ceil(H / 16) * 4);
  let across = 1,
    down = 1;
  for (;;) {
    const [{ long: w }] = along(W, across),
      [{ long: h }] = along(H, down);
    if (w * h <= MOST) break;
    if (w > h) across++;
    else down++;
  }
  // memory nothing will read again is the next layer's
  const free: { size: number; at: B }[] = [],
    room = (size: number) => {
      const i = free.findIndex((b) => b.size === size);
      return i < 0 ? { size, at: run.buffer(size) } : free.splice(i, 1)[0];
    };
  type Room = ReturnType<typeof room>;
  const step = (
    pipe: string,
    layer: Record<string, number>,
    all: Record<number, B>,
    groups: number[],
  ) => {
    const is = { W, H, ...layer } as Record<string, number>,
      job = new Uint32Array(20);
    "w h left right gives first half pool last x y l t r b W H"
      .split(" ")
      .forEach((name, i) => (job[i] = is[name] ?? 0));
    new Float32Array(job.buffer)[17] = is.kept ?? 0;
    run.step(pipe, job, all, groups.map(Math.ceil));
  };
  step("parts", {}, { 8: dots, 15: exposure }, [W / 128, H / 128, 1]);
  step("expose", {}, { 15: exposure }, [1, 1, 1]);
  /** What a layer gives: how big it is, and how many fours of numbers a dot has. */
  type Made = { at: Room; w: number; h: number; four: number };
  const layer = (
      name: string,
      gives: number,
      a: Made,
      b?: Made,
      { half: up = false, pool = false, last = false } = {},
    ): Made => {
      const { w, h } = up ? b! : a,
        less = pool ? 2 : 1,
        four = 2 * Math.ceil(gives / 8),
        // a chip that does sixteen dots at once may look past the last
        at = room(((w * h) / less ** 2 + 64) * four * 8),
        near = name.endsWith("spat_conv");
      step(
        near ? "fold" : "flat",
        {
          w,
          h,
          left: a.four,
          right: b?.four ?? 0,
          gives: four,
          first: first[name],
          half: +up,
          pool: +pool,
          last: +last,
          kept: kept(name),
        },
        // where there's only one to read, the other is something nothing's written to
        { 16: network, 17: a.at.at, 18: b?.at.at ?? exposure, 19: at.at },
        [...(near ? [w / 16, h / 16] : [w / less / 8, h / less / 8]), four / 2],
      );
      return { at, w: w / less, h: h / less, four };
    },
    done = (...m: Made[]) => m.forEach((x) => free.push(x.at));
  for (const y of along(H, down))
    for (const x of along(W, across)) {
      const [w, h] = [x.long, y.long],
        tile = { w, h, x: x.at, y: y.at, l: x.from, t: y.from, r: x.to, b: y.to },
        size = Array.from({ length: 5 }, (_, l) => (w >> l) * (h >> l)).reduce((a, b) => a + b) * 8,
        [sizes, cleaned] = [room(size), room(size)],
        answers: Made[] = [],
        says = (name: string, l: number, of: Made) => {
          answers[l] = layer(`${name}.fe_conv`, l < 4 ? 120 : 100, of, undefined, { last: true });
        };
      let now: Made = { at: room(w * h * 64), w: w / 2, h: h / 2, four: 32 };
      const was = [now];
      step("enter", tile, { 8: dots, 15: exposure, 16: network, 19: now.at.at, 20: sizes.at }, [
        w / 16,
        h / 16,
        1,
      ]);
      for (const [name, gives] of DOWN) {
        const near = layer(`${name}.spat_conv`, gives, now),
          more = layer(`${name}.expd_conv`, gives * 2, near);
        now = layer(`${name}.proj_conv`, gives, more, near, { pool: true });
        done(near, more);
        was.push(now);
      }
      const low = layer("enc4a.spat_conv", 192, was.pop()!);
      done(now);
      now = layer("enc4b.spat_conv", 128, low);
      done(low);
      says("enc4b", 4, now);
      UP.forEach(([name, gives], i) => {
        const before = was.pop()!,
          near = layer(`${name}.spat_conv`, gives, now, before, { half: true });
        done(now, before);
        const more = layer(`${name}.expd_conv`, gives * 2, near);
        now = more;
        if (name !== "dec0") {
          now = layer(`${name}.proj_conv`, gives, more, near);
          done(more);
        }
        done(near);
        says(name, 3 - i, now);
      });
      done(now);
      for (let l = 1; l < 5; l++)
        step("halve", { ...tile, last: l }, { 20: sizes.at }, [(w >> l) / 8, (h >> l) / 8, 1]);
      for (let l = 4; l >= 0; l--) {
        const a = answers[l];
        step(
          "gather",
          { ...tile, last: l, left: a.four },
          { 8: dots, ...out, 15: exposure, 17: a.at.at, 20: sizes.at, 21: cleaned.at },
          [(w >> l) / 8, (h >> l) / 8, 1],
        );
        done(a);
      }
      free.push(sizes, cleaned);
    }
}

/** Makes the light in `dots` clean, into `out`, by WebGPU. */
export async function cleaner(W: number, H: number, dots: GPUBuffer, out: GPUBuffer) {
  const half = device.features.has("shader-f16") ? "16" : "",
    shaders = entries(code),
    pipes = Object.fromEntries(
      await Promise.all(
        ["parts", "expose", "enter", "halve", "gather", "fold", "flat"].map(async (name) => [
          name,
          await device.createComputePipelineAsync({
            layout: "auto",
            compute: {
              module: device.createShaderModule({ code: shaders[name + half] ?? shaders[name] }),
            },
          }),
        ]),
      ),
    ) as Record<string, GPUComputePipeline>,
    buffers: GPUBuffer[] = [],
    steps: { pipe: string; its: GPUBindGroup; groups: number[] }[] = [],
    buffer = (
      size: number,
      what?: ArrayBufferView<ArrayBuffer>,
      usage = GPUBufferUsage.STORAGE,
    ) => {
      const b = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
      if (what) device.queue.writeBuffer(b, 0, what);
      buffers.push(b);
      return b;
    },
    step: Runner<GPUBuffer>["step"] = (pipe, layer, all, groups) => {
      const its = device.createBindGroup({
        layout: pipes[pipe].getBindGroupLayout(0),
        entries: Object.entries({ 14: buffer(80, layer, GPUBufferUsage.UNIFORM), ...all }).map(
          ([binding, buffer]) => ({ binding: +binding, resource: { buffer } }),
        ),
      });
      steps.push({ pipe, its, groups });
    };
  plan(W, H, { buffer, step }, dots, { 11: out });
  return {
    clean() {
      // a layer at a time, so a slow chip isn't thought to have hung
      for (const { pipe, its, groups } of steps) {
        const e = device.createCommandEncoder(),
          c = e.beginComputePass();
        c.setPipeline(pipes[pipe]);
        c.setBindGroup(0, its);
        c.dispatchWorkgroups(groups[0], groups[1], groups[2]);
        c.end();
        device.queue.submit([e.finish()]);
      }
    },
    end() {
      for (const b of buffers) b.destroy();
    },
  };
}
