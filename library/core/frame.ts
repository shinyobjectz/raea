// A logo comes as anything: a finished tile, a bare mark that runs to its own edges, a word with room around it. Each is
// looked at once, and shown on its own background with the same air around it, so they sit together as one set.
export type Framed = { on?: string; how?: string };

/** What's behind the mark, how big the mark is and where, all in parts of the square it's drawn in. */
export function frame(px: Uint8ClampedArray, side: number, w: number, h: number): Framed {
  const at = (x: number, y: number) => {
      const i = (y * side + x) * 4;
      return [px[i], px[i + 1], px[i + 2], px[i + 3]];
    },
    far = (a: number[], b: number[]) => Math.max(...[0, 1, 2].map((k) => Math.abs(a[k] - b[k]))),
    x0 = Math.floor((side - w) / 2),
    y0 = Math.floor((side - h) / 2),
    edge: number[][] = [];
  // a pixel in, since the last one is often half there
  for (let x = 1; x < w - 1; x++) edge.push(at(x0 + x, y0 + 1), at(x0 + x, y0 + h - 2));
  for (let y = 1; y < h - 1; y++) edge.push(at(x0 + 1, y0 + y), at(x0 + w - 2, y0 + y));
  const solid = edge
      .filter((c) => c[3] > 200)
      .sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]),
    tile = solid.length > edge.length * 0.6 ? solid[solid.length >> 1] : undefined;
  // a photo, or colours that run to the edge: it's all of it, as it is
  if (tile && solid.filter((c) => far(c, tile) < 24).length < solid.length * 0.9) return {};
  let [l, t, r, b, light, n] = [side, side, 0, 0, 0, 0];
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      const c = at(x, y);
      if (c[3] < 40 || (tile && far(c, tile) < 40)) continue;
      l = Math.min(l, x);
      r = Math.max(r, x + 1);
      t = Math.min(t, y);
      b = Math.max(b, y + 1);
      light += (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;
      n++;
    }
  if (!n) return {};
  const wide = (r - l) / side,
    high = (b - t) / side,
    // a square one is as big to the eye as a long one that's longer
    by = Math.min(0.62 / Math.sqrt(wide * high), 0.8 / Math.max(wide, high)),
    off = (from: number, to: number) => `${(50 - ((from + to) / 2 / side) * 100).toFixed(1)}%`;
  return {
    on: tile ? `rgb(${tile.slice(0, 3).join(" ")})` : light / n > 0.8 ? "#171717" : "#fff",
    how: `scale(${by.toFixed(3)}) translate(${off(l, r)}, ${off(t, b)})`,
  };
}

const SIDE = 64;
/** The same of a picture on the page. One from another address may not let itself be read, and is then shown as it is. */
export function look(img: HTMLImageElement): Framed {
  const by = SIDE / Math.max(img.naturalWidth, img.naturalHeight, 1),
    [w, h] = [img.naturalWidth, img.naturalHeight].map((n) => Math.max(4, Math.round(n * by))),
    pen = Object.assign(document.createElement("canvas"), { width: SIDE, height: SIDE }).getContext(
      "2d",
      { willReadFrequently: true },
    )!;
  pen.drawImage(img, Math.floor((SIDE - w) / 2), Math.floor((SIDE - h) / 2), w, h);
  try {
    return frame(pen.getImageData(0, 0, SIDE, SIDE).data, SIDE, w, h);
  } catch {
    return {};
  }
}
