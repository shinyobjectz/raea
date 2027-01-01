// Shape a stream of air into the broadband agitation inside a vessel.
// Separate seeds let an editor keep the water but replace its steam or
// the much shorter cavities collapsing at the surface.
import { seeded } from "../../dice.ts";
import { RATE } from "../cut.ts";
import type { Layer } from "./plan.ts";

export function heat(x: Float32Array, layer: Layer) {
  const {
    mode,
    params: [bodyHz, bubbleRate, steamHz],
    rise,
    powered,
  } = layer.heat!;
  const random = seeded(
    layer.texture!.seed + (mode === "water" ? 53 : mode === "bubbles" ? 193 : 589),
  );
  const pole = (f: number) => 1 - Math.exp((-2 * Math.PI * f) / RATE);
  const volume = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / (x.length || 1)) || 0.01;
  const body = pole(bodyHz),
    air = pole(steamHz),
    drift = pole(3),
    len = x.length;
  if (mode === "bubbles") {
    // Short, rising chirps overlap at high temperature. Preserve their
    // irregular spacing instead of replaying a stream of large gulps.
    x.fill(0);
    for (let i = 0; i < len; ) {
      const t = rise ? Math.min(1, i / powered) : 0.91;
      const strength = 0.08 + 0.92 * t * t;
      i += Math.max(
        1,
        Math.round(
          (-Math.log(Math.max(random(), 1e-6)) * RATE) / (Math.max(1, bubbleRate) * strength),
        ),
      );
      const time = (0.0019 + 0.0053 * random()) * RATE;
      const omega = (2 * Math.PI * (275 + 1330 * random() ** 2)) / RATE;
      const decay = Math.exp(-1 / time);
      let level = (0.24 + random() ** 3) * volume * strength;
      for (let j = 0; j < time * 5 && i + j < len; j++) {
        x[i + j] += level * Math.sin(omega * j * (1 + (0.022 * j) / time));
        level *= decay;
      }
    }
  } else {
    const steam = mode === "steam";
    let low = 0,
      high = 0,
      env = 0,
      slow = 0,
      second = 0,
      last = 0,
      older = 0,
      dc = 0;
    const sub = pole(bodyHz * 0.62);
    const r = Math.exp((-Math.PI * bodyHz * 0.52) / RATE),
      a = 2 * r * Math.cos((2 * Math.PI * bodyHz) / RATE);
    for (let i = 0; i < len; i++) {
      const t = rise ? Math.min(1, i / powered) : 0.91;
      const noise = (random() - 0.5) * 2;
      env += drift * (Math.abs(x[i]) / volume - env);
      const flutter = Math.min(1.4, 0.32 + 0.73 * env);
      low += body * (noise - low);
      high += air * (noise - high);
      slow += body * (x[i] - slow);
      second += body * (slow - second);
      const resonance = a * last - r * r * older + noise * (1 - r);
      older = last;
      last = resonance;
      const roar =
        second + volume * (0.29 * resonance + (3.9 - 1.5 * t) * low + (0.29 - 0.17 * t) * high);
      dc += sub * (roar - dc);
      x[i] = (steam ? volume * (noise - high) * (0.15 + 0.85 * t * t) : roar - dc) * flutter;
    }
  }
  // A low rumble develops first. After switch-off the high-pressure
  // noise falls away faster than bubbling in the vessel.
  const edge = Math.max(1, Math.min(0.075 * RATE, len / 3));
  for (let i = 0; i < len; i++) {
    const u = rise ? Math.min(1, Math.max(0, (i / powered - 0.055) * 4.1)) : 1;
    const z = i > powered ? (i - powered) / (len - powered) : 0;
    const fade = z ? (1 - z * z) * Math.exp(-z * (mode === "steam" ? 6 : 2.15)) : 1;
    x[i] *=
      (0.003 + 0.997 * u * u * (3 - 2 * u)) * fade * Math.min(1, i / edge, (len - 1 - i) / edge);
  }
  return x;
}
