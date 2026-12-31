// A decoded picture as the numbers it was written in, for the shader to make colours of. A browser makes its own of them, and
// each makes others: Chrome on a Mac brightens what the chip decodes, Safari takes small footage's for large footage's.
import type { VideoSample } from "mediabunny";
import type { Look } from "./clips";

export type Numbers = {
  /** where in the picture they're from: only what's drawn is asked for, which of a wide one for a tall film is a third */
  from?: [number, number];
  width: number;
  height: number;
  /** light, then blue and red in turn at half the size */
  data: Uint8Array<ArrayBuffer>;
  planes: [PlaneLayout, PlaneLayout];
};
/** What the shader is told: the part that's read of the picture, the way the file's picture lies, how many looks at it each
 *  pixel takes where it shrinks, and what makes light, blue and red into colours. */
export type Told = { part: number[]; across: number[]; corner: number[]; looks: number[] } & {
  light: number[];
  tint: number[];
};
/** Which way the file's own picture lies: its corner, and the way across and down, for each turn a phone gives it. */
const TURNED: Record<number, number[]> = {
  0: [1, 0, 0, 1, 0, 0],
  90: [0, -1, 1, 0, 0, 1],
  180: [-1, 0, 0, -1, 1, 1],
  270: [0, 1, -1, 0, 1, 0],
};
/** How much red and blue there is in light, by how a file's colours are written. */
const KINDS: Record<string, [number, number]> = {
  bt709: [0.2126, 0.0722],
  smpte170m: [0.299, 0.114],
  bt470bg: [0.299, 0.114],
  "bt2020-ncl": [0.2627, 0.0593],
};
/** `colours` is how the file's are written, which its frame may not say, or says wrongly. */
export function told(
  s: VideoSample,
  { part, size, of, colours }: Look,
  { colorSpace: { fullRange } }: VideoFrame,
  n?: Numbers,
): Told {
  const [r, b] = KINDS[colours] ?? KINDS.bt709,
    [ax, ay, dx, dy, cx, cy] = TURNED[s.rotation],
    [x, y, w, h] = n?.from ? [...n.from, n.width, n.height] : [0, 0, ...of],
    [zero, light, tint] = fullRange ? [0, 1, 1] : [16 / 255, 255 / 219, 255 / 224];
  return {
    part: [(part[0] - x) / w, (part[1] - y) / h, part[2] / w, part[3] / h],
    across: [ax, ay, dx, dy],
    corner: [cx, cy],
    looks: [0, 1].map((i) => Math.min(4, Math.max(1, Math.round(part[i + 2] / size[i])))),
    light: [zero, light],
    // red by red; green by blue and by red; blue by blue
    tint: [
      2 * (1 - r),
      (-2 * b * (1 - b)) / (1 - r - b),
      (-2 * r * (1 - r)) / (1 - r - b),
      2 * (1 - b),
    ].map((n) => n * tint),
  };
}

const spare: Uint8Array<ArrayBuffer>[] = [];
const room = (size: number) => {
  const i = spare.findIndex((b) => b.length === size);
  return i < 0 ? new Uint8Array(size) : spare.splice(i, 1)[0];
};
/** Its numbers have been handed on. */
export const done = ({ data }: Numbers) => {
  if (spare.push(data) > 8) spare.shift();
};
/** Nothing where the browser keeps them to itself, as Chrome does with 10 bits. */
export async function numbers(
  frame: VideoFrame,
  { rotation }: VideoSample,
  { part, of }: Look,
): Promise<Numbers | undefined> {
  if (frame.format !== "NV12" && frame.format !== "I420") return;
  const { x: left, y: top, width: w0, height: h0 } = frame.visibleRect!,
    // one that lies on its side is taken whole
    [x, y, width, height] = rotation || w0 !== of[0] || h0 !== of[1] ? [0, 0, w0, h0] : part,
    rect = { x: left + x, y: top + y, width, height },
    from: Numbers["from"] = rotation ? undefined : [x, y],
    had = room(frame.allocationSize({ rect })),
    [light, blue, red] = await frame.copyTo(had, { rect });
  if (!red) return { from, width, height, data: had, planes: [light, blue] };
  const w = (width + 1) >> 1,
    h = (height + 1) >> 1,
    start = light.stride * height,
    data = room(start + w * h * 2);
  data.set(had.subarray(light.offset, light.offset + start));
  for (let y = 0, to = start; y < h; y++)
    for (let x = 0; x < w; x++) {
      data[to++] = had[blue.offset + y * blue.stride + x];
      data[to++] = had[red.offset + y * red.stride + x];
    }
  spare.push(had);
  return {
    from,
    width,
    height,
    data,
    planes: [
      { offset: 0, stride: light.stride },
      { offset: start, stride: w * 2 },
    ],
  };
}
let drawing: OffscreenCanvasRenderingContext2D | undefined;
/** The picture drawn on a page instead, which every browser gets nearly right. */
export function page(frame: VideoFrame) {
  const { displayWidth: w, displayHeight: h } = frame;
  if (drawing?.canvas.width !== w || drawing.canvas.height !== h)
    drawing = new OffscreenCanvas(w, h).getContext("2d", { alpha: false })!;
  drawing.drawImage(frame, 0, 0);
  return drawing.canvas;
}
