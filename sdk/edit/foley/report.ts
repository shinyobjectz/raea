import { attacks } from "../cues.ts";
import type { Direction } from "../foley.ts";
import type { Plan } from "./plan.ts";

/** Keep the author's own terms. A lone note goes straight through as a prompt. */
export function describe({ note, tags }: Direction) {
  return [note, ...Object.entries(tags ?? {}).map(([name, value]) => name + " · " + value)]
    .filter(Boolean)
    .join("\n");
}

/** Peak sample, first attack and separate later attacks are alternatives for the editor. */
export function measure(x: Float32Array) {
  const length = x.length / 2,
    hits = attacks(x).map((a) => a.at),
    envelope = new Array<number>(96).fill(0);
  let peak = 0,
    peakAt = 0,
    sum = 0;
  for (let i = 0; i < length; i++) {
    const l = x[i * 2],
      r = x[i * 2 + 1],
      level = Math.max(Math.abs(l), Math.abs(r)),
      bar = Math.floor((i * envelope.length) / length);
    sum += l * l + r * r;
    envelope[bar] = Math.max(envelope[bar], level);
    if (level > peak) {
      peak = level;
      peakAt = i;
    }
  }
  return {
    length,
    attacks: hits,
    accent: hits[0] ?? (peak ? peakAt : 0),
    peakAt,
    peakDb: db(peak * peak),
    rmsDb: db(sum / x.length),
    envelope: envelope.map((level) => +level.toFixed(4)),
  };
}
const db = (power: number) => (power > 0 ? +(10 * Math.log10(power)).toFixed(1) : null);
// Convert interleaved PCM for analysis without decoding a new file.
export function stereo(raw: Buffer, plan?: Plan) {
  const stride = plan?.placement ? 4 : 2;
  const sound = new Float32Array((raw.length * 2) / stride);
  for (let i = 0, j = 0; i < raw.length; i += stride) {
    sound[j++] = raw.readInt16LE(i) / 32768;
    sound[j++] = raw.readInt16LE(i + stride - 2) / 32768;
  }
  return sound;
}
