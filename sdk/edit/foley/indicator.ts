// Follow a status light in a nominated area. A persistent local level
// change and its return can mark the operating interval of an appliance
// long after the hand that started it has left the frame.
export type Interval = { start: number; end: number; x: number; y: number };
type State = { at: number; off: number; on: number; deviation: number };
export function indicator(box: number[], width: number, height: number) {
  const [left, top, right, bottom] = box;
  const x0 = Math.floor(width * left),
    y0 = Math.floor(height * top);
  const x1 = Math.ceil(width * right),
    y1 = Math.ceil(height * bottom);
  const points = new Map<number, State>();
  let best: Interval | undefined,
    score = 0;
  const luma = (x: Uint8Array, j: number) =>
    (x[j] + x[j + 1] + x[j + width] + x[j + width + 1]) * 0.25;
  function push(a: Uint8Array, b: Uint8Array, frame: number) {
    for (let y = y0; y < y1 - 1; y += 2)
      for (let x = x0; x < x1 - 1; x += 2) {
        const j = x + y * width;
        const off = luma(a, j),
          on = luma(b, j),
          diff = on - off;
        const s = points.get(j);
        if (s) {
          const contrast = Math.abs(s.on - s.off);
          const noise = Math.abs(on - s.on);
          if (noise < 0.45 * contrast) {
            s.deviation += noise * noise;
            continue;
          }
          points.delete(j);
          const n = frame - s.at;
          if (n >= 8 && Math.abs(on - s.off) < 0.25 * contrast && Math.abs(diff) > 0.5 * contrast) {
            const strength = (contrast * Math.sqrt(n)) / (2 + Math.sqrt(s.deviation / n));
            if (strength > score) {
              best = { start: s.at, end: frame, x: (x + 1) / width, y: (y + 1) / height };
              score = strength;
            }
          }
        }
        if (Math.abs(diff) > 15) points.set(j, { at: frame, off, on, deviation: 0 });
      }
  }
  return { push, finish: () => best };
}
