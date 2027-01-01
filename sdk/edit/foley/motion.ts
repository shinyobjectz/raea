// A silent shot at 24 fps. Three small luma frames suffice for the timing
// model. A vertical highlight and the leading edge of a dark moving shape
// give optional local evidence for flows and footsteps.
import { once } from "node:events";
import { ffmpegPipe } from "../../ffmpeg.ts";
import type { Direction } from "../foley.ts";
import { indicator, type Interval } from "./indicator.ts";

export const fps = 24;
export type Motion = {
  rows: number[][];
  streaks: number[][];
  tips: number[];
  highlights?: number[];
  locations?: [pan: number, extent: number, support: number][];
  // Local reversals and changes of speed. A palette trained on these can
  // distinguish the loud part of a gesture from its broadest movement.
  impacts?: number[][];
  // Lower extent of changed pixels, plus the energy near that edge.
  // It can stop moving while a hand higher in the shot keeps travelling.
  support?: [extent: number, energy: number][];
  regions?: Record<string, Motion>;
  indicators?: Record<string, Interval>;
};
const tile = 8,
  width = 128,
  height = 72;
const pixels = width * height,
  count = pixels / (tile * tile);

type Region = [left: number, top: number, right: number, bottom: number];
const areas: Record<string, Region> = {
  left: [0, 0, 0.5, 1],
  right: [0.5, 0, 1, 1],
  top: [0, 0, 1, 0.5],
  bottom: [0, 0.5, 1, 1],
  center: [0.25, 0.25, 0.75, 0.75],
};
function bounds(name: string): Region | undefined {
  if (Object.hasOwn(areas, name)) return areas[name];
  const terms = name.split(",").map((v) => v.trim());
  if (terms.length !== 4 || terms.some((v) => !v)) return;
  const box = terms.map(Number) as Region;
  const [l, t, r, b] = box;
  if (box.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && r > l && b > t) return box;
}
export function regionOf({ note, tags }: Direction) {
  const first = note?.split(/[,;\n+]|\b(?:then|while|alongside|and|plus|followed by)\b/i, 1)[0];
  return (tags?.region ?? first?.match(/\b(?:on|at|in) the (left|right|top|bottom|center)\b/i)?.[1])
    ?.trim()
    .toLowerCase();
}
export function regionMotion(picture: Motion, direction: Direction) {
  const key = regionOf(direction);
  return (key && picture.regions?.[key]) || picture;
}

// Collect only the areas requested by a direction, sharing one decode.
// Keep coordinates on the original screen so the stereo field stays intact.
export function tracker(detail = true, regions: string[] = [], indicators: string[] = []) {
  const main = localTracker(detail, undefined, indicators);
  const others = new Map<string, ReturnType<typeof localTracker>>();
  for (const name of new Set(regions)) {
    const box = bounds(name);
    if (box) others.set(name, localTracker(detail, box));
  }
  if (!others.size) return main;
  return {
    push(frame: Uint8Array) {
      main.push(frame);
      for (const region of others.values()) region.push(frame);
    },
    finish() {
      const result = main.finish();
      result.regions = Object.fromEntries([...others].map(([name, t]) => [name, t.finish()]));
      return result;
    },
  };
}
function localTracker(detail: boolean, region?: Region, indicators: string[] = []) {
  const lights = new Map<string, ReturnType<typeof indicator>>();
  for (const name of indicators) {
    const box = bounds(name);
    if (box) lights.set(name, indicator(box, width, height));
  }
  const [l, t, r, b] = region ?? [0, 0, 1, 1];
  // Use whole tiles, including at least one in each dimension.
  const x0 = Math.floor((l * width) / tile) * tile,
    y0 = Math.floor((t * height) / tile) * tile;
  const x1 = Math.ceil((r * width) / tile) * tile,
    y1 = Math.ceil((b * height) / tile) * tile;
  const tiles = ((x1 - x0) * (y1 - y0)) / (tile * tile);
  let prev: Uint8Array | undefined, last: Uint8Array | undefined;
  const rows: number[][] = [],
    streaks: number[][] = [],
    tips: number[] = [],
    highlights: number[] = [],
    impacts: number[][] = [],
    support: [number, number][] = [],
    vertical: number[] = [],
    locations: [number, number, number][] = [];
  function read(a: Uint8Array, b: Uint8Array, c: Uint8Array) {
    if (lights.size) for (const probe of lights.values()) probe.push(a, b, rows.length);
    const lines: number[] = [];
    const stats = new Float64Array(27);
    stats[19] = -Infinity;
    let elevation = 0;
    function add(i: number, x: number) {
      stats[i] += x;
      stats[i + 1] = Math.max(stats[i + 1], x);
      stats[i + 2] += x * x;
    }
    let mass = 0,
      moment = 0,
      squares = 0;
    let brightPixels = 0,
      moving = 0,
      total = 0,
      peak = 0,
      turn = 0,
      rebound = 0,
      stop = 0,
      arrest = 0,
      change = 0,
      active = 0;
    const lower = new Uint8Array(height);
    const verticalMotion = new Uint32Array(height);
    for (let y = 0; y < height; y += tile)
      for (let x = 0; x < width; x += tile) {
        if (x < x0 || x >= x1 || y < y0 || y >= y1) {
          lines.push(0);
          continue;
        }
        let before = 0,
          after = 0,
          across = 0,
          acceleration = 0,
          changed = 0,
          stripe = 0;
        for (let r = 0; r < tile; r++) {
          let bright = 0;
          for (let j = (y + r) * width + x, end = j + tile; j < end; j++) {
            const past = Math.abs(b[j] - a[j]);
            if (past > 8) verticalMotion[y + r] += past - 8;
            if (b[j] > 220) brightPixels++;
            before += past;
            after += Math.abs(b[j] - c[j]);
            across += Math.abs(c[j] - a[j]);
            if (detail) acceleration += Math.abs(a[j] + c[j] - 2 * b[j]);
            if (past > 10) changed++;
            if (x >= tile && x + tile < width)
              bright = Math.max(bright, b[j] - Math.max(b[j - 3], b[j + 3]));
            if (x >= x0 + (x1 - x0) * 0.25 && x < x1 - (x1 - x0) * 0.25 && b[j] < 61)
              lower[y + r]++;
          }
          stripe += bright;
        }
        lines.push(Math.round(stripe / tile));
        const size = tile * tile;
        const travel = before / size;
        const reverse = (before + after - across) / (2 * size);
        const settle = travel / (1 + after / (size * 6));
        if (detail) {
          const next = after / size,
            denom = 0.5 + travel + next;
          const decel = Math.max(0, travel - next),
            jerk = acceleration / size;
          add(0, decel);
          add(3, (2 * reverse) / denom);
          add(6, 2 * reverse * Math.sqrt(travel));
          add(9, jerk);
          add(12, jerk / (denom + 0.1));
          add(15, travel * next);
          add(18, (travel - next) / denom);
          add(21, decel * 2 * reverse);
          add(24, Math.min(travel, next));
          elevation += travel * (y / tile);
        }
        // Effective screen area from the participation ratio. Suppress
        // isolated noise and hard cuts without needing a second image pass.
        const local = Math.max(0, travel - 2) * Math.min(1, changed / 12);
        mass += local;
        moment += local * ((2 * x + tile) / width - 1);
        squares += local * local;
        total += travel;
        peak = Math.max(peak, travel);
        turn += reverse;
        rebound = Math.max(rebound, reverse);
        stop += settle;
        arrest = Math.max(arrest, settle);
        change += Math.abs(after - before) / size;
        moving += changed;
        if (changed > size * 0.15) active++;
      }
    let tip = Math.ceil(height * 0.36);
    while (tip < height && lower[tip] < 3) tip++;
    tips.push(tip / height);
    const sum = verticalMotion.reduce((a, b) => a + b, 0);
    let bottom = y1 - 1,
      tail = 0;
    while (bottom >= y0 && tail + verticalMotion[bottom] <= sum * 0.013)
      tail += verticalMotion[bottom--];
    for (let i = bottom; i >= Math.max(bottom - 6, y0); i--) tail += verticalMotion[i];
    support.push([bottom < y0 ? 0 : (bottom + 1) / height, tail]);
    if (detail) {
      for (let i = 0; i < stats.length; i += 3) {
        stats[i] /= tiles;
        stats[i + 2] = Math.sqrt(stats[i + 2] / tiles);
      }
      impacts.push(Array.from(stats));
      vertical.push(elevation / (total + 0.001));
    }
    highlights.push(brightPixels);
    locations.push(
      mass > 0 && active < count * 0.8
        ? [moment / mass, (mass * mass) / (squares * count), Math.min(1, mass / 64)]
        : [0, 0, 0],
    );
    rows.push([
      total / tiles,
      peak,
      turn / tiles,
      rebound,
      stop / tiles,
      arrest,
      change / tiles,
      (moving * 100) / (tiles * tile * tile),
      (active * 100) / tiles,
    ]);
    streaks.push(lines);
  }
  return {
    push(frame: Uint8Array) {
      if (last) read(prev ?? last, last, frame);
      prev = last;
      last = frame;
    },
    finish(): Motion {
      if (last) read(prev ?? last, last, last);
      last = undefined;
      if (detail)
        for (let i = 0; i < vertical.length; i++) {
          const h = vertical[i],
            a = vertical[i - 1] ?? h,
            b = vertical[i + 1] ?? h;
          impacts[i][27] = Math.abs(h - a);
          impacts[i][28] = Math.abs(a + b - 2 * h);
        }
      const result: Motion = {
        rows,
        streaks,
        tips,
        locations,
        highlights,
        support,
        impacts: detail ? impacts : undefined,
      };
      for (const [k, probe] of lights) {
        const interval = probe.finish();
        if (interval) (result.indicators ??= {})[k] = interval;
      }
      return result;
    },
  };
}

/** Decode a whole edit once. Optional cut points are the first frame of
 * each new shot on the 24 fps analysis clock, relative to the requested
 * window. Finish the preceding shot before feeding the next frame. */
export async function* shots(
  file: string,
  cuts: Iterable<number> = [],
  start = 0,
  seconds?: number,
  detail = true,
  regions: string[] = [],
  indicators: string[] = [],
): AsyncGenerator<Motion> {
  const boundaries = new Set(cuts);
  let analysis = tracker(detail, regions, indicators),
    frame = 0;
  const child = ffmpegPipe(
    [
      "-v",
      "error",
      "-threads",
      "2",
      ...(start > 0 ? ["-ss", String(start)] : []),
      "-i",
      file,
      "-map",
      "0:v:0",
      ...(seconds ? ["-t", String(seconds)] : []),
      "-vf",
      `setpts=PTS-STARTPTS,fps=${fps},scale=${width}:${height}:flags=area,format=gray`,
      "-f",
      "rawvideo",
      "-",
    ],
    ["ignore", "pipe", "pipe"],
  );
  const ended = once(child, "close");
  let error = "",
    rest: Buffer = Buffer.alloc(0);
  child.stderr!.on("data", (d) => (error += d));
  try {
    for await (const data of child.stdout!) {
      rest = rest.length ? Buffer.concat([rest, data]) : data;
      let at = 0;
      while (at + pixels <= rest.length) {
        if (frame && boundaries.has(frame)) {
          yield analysis.finish();
          analysis = tracker(detail, regions, indicators);
        }
        analysis.push(rest.subarray(at, at + pixels));
        frame++;
        at += pixels;
      }
      rest = rest.subarray(at);
    }
    const [code] = await ended;
    if (code !== 0 || rest.length) throw Error(error.trim() || "Could not read pictures");
    if (frame) yield analysis.finish();
  } finally {
    if (child.exitCode === null && !child.killed) child.kill();
  }
}

export async function motion(
  file: string,
  start = 0,
  seconds?: number,
  detail = true,
  regions: string[] = [],
  indicators: string[] = [],
): Promise<Motion> {
  for await (const one of shots(file, [], start, seconds, detail, regions, indicators)) return one;
  return tracker(detail, regions, indicators).finish();
}
