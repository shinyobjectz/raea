// paint.ts as it is, but a font is taken once.
import { font as take, paint as real } from "../../paint.ts";
import type { El } from "../../scene";

export { families, lines, outlines } from "../../paint.ts";
const taken = new Map<string, Promise<void>>();
export const fonts = async (files: string[] = []) => {
  for (const f of files) await (taken.get(f) ?? taken.set(f, take(f)).get(f)!);
};
export const spent = { painting: 0, paints: 0, worst: 0 };
export async function paint(el: El, scale: number, pixels: boolean): ReturnType<typeof real> {
  const t = performance.now(),
    done = await real(el, scale, pixels),
    took = performance.now() - t;
  spent.painting += took;
  spent.paints++;
  spent.worst = Math.max(spent.worst, took);
  return done;
}
