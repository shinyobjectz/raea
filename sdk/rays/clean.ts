// The network that makes followed light clean (clean.slang): its layers, its numbers, and the memory they take turns with.
import { readFileSync } from "node:fs";
import { device } from "../gpu";
import { resolve } from "../path";
import tza from "./clean.tza" with { type: "file" };
import code from "./clean.wgsl" with { type: "text" };
import { entries } from "./entries";

/** Each layer: how many numbers it gives, what it reads (a layer half as big first, if there are two), and whether it's then
 *  halved. "in" is the light, the colours and which way they face. */
const LAYERS: Record<string, [gives: number, reads: string[], pool?: boolean]> = {
  enc_conv0: [32, ["in"]],
  enc_conv1: [32, ["enc_conv0"], true],
  enc_conv2: [48, ["enc_conv1"], true],
  enc_conv3: [64, ["enc_conv2"], true],
  enc_conv4: [80, ["enc_conv3"], true],
  enc_conv5a: [96, ["enc_conv4"]],
  enc_conv5b: [96, ["enc_conv5a"]],
  dec_conv4a: [112, ["enc_conv5b", "enc_conv3"]],
  dec_conv4b: [112, ["dec_conv4a"]],
  dec_conv3a: [96, ["dec_conv4b", "enc_conv2"]],
  dec_conv3b: [96, ["dec_conv3a"]],
  dec_conv2a: [64, ["dec_conv3b", "enc_conv1"]],
  dec_conv2b: [64, ["dec_conv2a"]],
  dec_conv1a: [64, ["dec_conv2b", "in"]],
  dec_conv1b: [32, ["dec_conv1a"]],
  dec_conv0: [3, ["dec_conv1b"]],
};
/** Dots in one go, and how many past a tile's edge it has to see. */
const MOST = 2 ** 21,
  EDGE = 96,
  fours = (n: number) => Math.ceil(n / 4),
  whole = (n: number) => Math.ceil(n / 16) * 16;

/** The numbers in clean.tza (Open Image Denoise's core/tza.cpp), as `fold` reads them: for eight it gives, what's added to
 *  them, then for every four it reads and each of nine dots, what each of the four is times. */
function numbers() {
  const file = readFileSync(resolve(import.meta.dir, tza)),
    found: Record<string, [dims: number[], at: Uint16Array]> = {};
  let o = Number(file.readBigUInt64LE(4)) + 4;
  for (let left = file.readUInt32LE(o - 4); left--; ) {
    const long = file.readUInt16LE(o),
      name = file.toString("utf8", o + 2, (o += 2 + long)),
      many = file[o++],
      dims = Array.from({ length: many }, (_, i) => file.readUInt32LE(o + i * 4)),
      at = Number(file.readBigUInt64LE((o += many * 5 + 1)));
    o += 8;
    found[name] = [
      dims,
      new Uint16Array(
        file.buffer,
        file.byteOffset + at,
        dims.reduce((a, b) => a * b),
      ),
    ];
  }
  const all: number[] = [],
    first: Record<string, number> = {};
  for (const name in LAYERS) {
    const [[gives, reads], times] = found[`${name}.weight`],
      plus = found[`${name}.bias`][1];
    first[name] = all.length / 4;
    for (let g = 0; g < gives; g += 8) {
      for (let i = 0; i < 8; i++) all.push(plus[g + i] ?? 0);
      for (let r = 0; r < reads; r += 4)
        for (let dot = 0; dot < 9; dot++)
          for (let half = 0; half < 8; half += 4)
            for (let c = 0; c < 4; c++)
              for (let i = 0; i < 4; i++) {
                const to = g + half + i;
                all.push(to < gives && r + c < reads ? times[(to * reads + r + c) * 9 + dot] : 0);
              }
    }
  }
  return { all: new Uint16Array(all), first };
}

/** Where tiles begin along one side, each as long as `long`. */
const along = (size: number, many: number) => {
  const long = many === 1 ? whole(size) : whole((size - 2 * EDGE) / many + 2 * EDGE);
  return Array.from({ length: many }, (_, i) => {
    const at = i * (long - 2 * EDGE);
    return { long, at, from: i ? at + EDGE : 0, to: i === many - 1 ? size : at + long - EDGE };
  });
};

/** Makes the light in `dots` clean, into `out`. */
export async function cleaner(W: number, H: number, dots: GPUBuffer, out: GPUBuffer) {
  const fold = device.features.has("shader-f16") ? "fold16" : "fold",
    shaders = entries(code),
    names = ["parts", "expose", "enter", fold, "leave"],
    pipes = Object.fromEntries(
      await Promise.all(
        names.map(async (name) => [
          name,
          await device.createComputePipelineAsync({
            layout: "auto",
            compute: { module: device.createShaderModule({ code: shaders[name] }) },
          }),
        ]),
      ),
    ) as Record<string, GPUComputePipeline>,
    buffers: GPUBuffer[] = [],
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
    { all, first } = numbers(),
    network = buffer(all.byteLength, all),
    exposure = buffer(4 + Math.ceil(W / 16) * Math.ceil(H / 16) * 4);
  let across = 1,
    down = 1;
  for (;;) {
    const [{ long: w }] = along(W, across),
      [{ long: h }] = along(H, down);
    if (w * h <= MOST) break;
    if (w > h) across++;
    else down++;
  }
  type Step = { pipe: string; its: GPUBindGroup; groups: [number, number, number] };
  const steps: Step[] = [],
    // memory nothing will read again is the next layer's
    free: GPUBuffer[] = [],
    room = (size: number) => {
      const i = free.findIndex((b) => b.size === size);
      return i < 0 ? buffer(size) : free.splice(i, 1)[0];
    };
  const step = (
    pipe: string,
    layer: Record<string, number>,
    all: Record<number, GPUBuffer>,
    groups: Step["groups"],
  ) => {
    const is = { W, H, ...layer } as Record<string, number>,
      job = new Uint32Array(20);
    "w h left right gives first half pool last x y l t r b W H"
      .split(" ")
      .forEach((name, i) => (job[i] = is[name] ?? 0));
    const its = device.createBindGroup({
      layout: pipes[pipe].getBindGroupLayout(0),
      entries: Object.entries({ 14: buffer(80, job, GPUBufferUsage.UNIFORM), ...all }).map(
        ([binding, buffer]) => ({ binding: +binding, resource: { buffer } }),
      ),
    });
    steps.push({ pipe, its, groups: groups.map(Math.ceil) as Step["groups"] });
  };
  step("parts", {}, { 8: dots, 15: exposure }, [W / 128, H / 128, 1]);
  step("expose", {}, { 15: exposure }, [1, 1, 1]);
  for (const y of along(H, down))
    for (const x of along(W, across)) {
      const [w, h] = [x.long, y.long],
        tile = { w, h, x: x.at, y: y.at, l: x.from, t: y.from, r: x.to, b: y.to },
        made: Record<string, { at: GPUBuffer; less: number; gives: number }> = {
          in: { at: room(w * h * 24), less: 1, gives: 3 },
        },
        layers = Object.entries(LAYERS);
      step("enter", tile, { 8: dots, 15: exposure, 11: made.in.at }, [w / 8, h / 8, 1]);
      layers.forEach(([name, [many, [one, two], pool]], i) => {
        const a = made[one],
          b = two ? made[two] : undefined,
          less = b?.less ?? a.less,
          gives = fours(many),
          after = pool ? less * 2 : less,
          at = room(((w * h) / after ** 2) * gives * 8);
        step(
          fold,
          {
            w: w / less,
            h: h / less,
            left: a.gives,
            right: b?.gives ?? 0,
            gives,
            first: first[name],
            half: +!!b,
            pool: +!!pool,
            last: +(name === "dec_conv0"),
          },
          // where there's only one to read, the other is something nothing's written to
          { 16: network, 17: a.at, 18: b?.at ?? exposure, 19: at },
          [w / less / 16, h / less / 16, gives / 2],
        );
        made[name] = { at, less: after, gives };
        for (const k of [one, two])
          if (k && !layers.slice(i + 1).some(([, [, reads]]) => reads.includes(k)))
            free.push(made[k].at);
      });
      const last = made.dec_conv0.at;
      step("leave", tile, { 8: dots, 10: last, 11: out, 15: exposure }, [w / 8, h / 8, 1]);
      free.push(last);
    }
  return {
    clean() {
      // a layer at a time, so a slow chip isn't thought to have hung
      for (const { pipe, its, groups } of steps) {
        const e = device.createCommandEncoder(),
          c = e.beginComputePass();
        c.setPipeline(pipes[pipe]);
        c.setBindGroup(0, its);
        c.dispatchWorkgroups(...groups);
        c.end();
        device.queue.submit([e.finish()]);
      }
    },
    end() {
      for (const b of buffers) b.destroy();
    },
  };
}
