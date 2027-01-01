// Color an existing motor or air source with the speed of its rotating
// parts. A motor coasts through pauses in the action. The paper or fabric
// touching it has its own pressure envelope.
import { RATE } from "../cut.ts";
import { fps } from "./motion.ts";
import type { Plan, Layer } from "./plan.ts";

export function drive(x: Float32Array, layer: Layer, plan: Plan) {
  const {
    params: [hz, spin, grit],
    start,
  } = layer.drive!;
  const n = RATE / fps;
  const rms = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / (x.length || 1)) || 0.01;
  const filter = 1 - Math.exp((-2 * Math.PI * hz * 2.6) / RATE);
  const spinup = Math.max(1, spin * RATE);
  const flywheel = 1 - Math.exp(-1 / (0.23 * RATE));
  let low = 0,
    mid = 0,
    env = 0,
    phase = 0,
    gear = 0,
    load = 0;
  for (let i = 0; i < x.length; i++) {
    const t = start ? Math.min(1, i / spinup) : 1;
    const speed = 1 - (1 - t) ** 3;
    const motion = plan.activity?.[Math.floor((i + layer.at) / n)] ?? 0.48;
    load += (motion - load) * flywheel;
    low += filter * (x[i] - low);
    mid += filter * (low - mid);
    env += 0.00032 * (Math.abs(x[i]) / rms - env);
    // Periodic shaft vibration under irregular broadband bearing noise.
    gear += (((2 * Math.PI * hz) / 8) * speed) / RATE;
    const revolution = Math.sin(gear);
    const drift = 0.985 + 0.023 * load + 0.007 * revolution + 0.014 * (env - 0.75);
    phase += ((2 * Math.PI * hz) / RATE) * (0.29 + 0.71 * speed) * drift;
    const body =
      0.54 * Math.sin(phase) +
      0.114 * Math.sin(phase * 2 + 0.06 * revolution) +
      0.052 * Math.sin(phase * 4);
    x[i] =
      speed *
      (rms * body * (0.85 + 0.18 * revolution) + 0.69 * mid + 0.17 * low + grit * (x[i] - low)) *
      (0.63 + 0.37 * load);
  }
  return x;
}
