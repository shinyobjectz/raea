// Render a plan offline. Only the finished effects track ever needs to travel
// with a scene. Keep the original cuts and the timing model out of playback.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "../../path.ts";
import { suggestRegion } from "../../sampler";
import { samples } from "../../ffmpeg.ts";
import { type Heard } from "../../scene.ts";
import { excite } from "../../foley.ts";
import { seeded } from "../../dice.ts";
import { mixer, loudness, RATE } from "../../sound.ts";
import { fps } from "./motion.ts";
import { place } from "./placement.ts";
import { heat } from "./heat.ts";
import { drive } from "./drive.ts";
import type { Palette, ResponseModes } from "./choice.ts";
import type { Plan, Layer } from "./plan.ts";

export type Kit = {
  palette: Palette;
  audio: Float32Array;
  details?: Float32Array;
  offset?: number;
  recordings?: Map<number, Float32Array | Error>;
  // Plans may combine tiny excerpts from opposite ends of a long bank.
  // The plan and palette always use the original, portable coordinates.
  positions?: Map<number, number>;
};

export function readPalette(file: string): Palette {
  const palette: Palette = JSON.parse(readFileSync(file, "utf8"));
  if (!palette.materials?.length || !palette.cuts?.length) throw Error("No sounds in this palette");
  delete palette.recordings;
  // A second bank can lie beside the first. Its cuts are numbered far above the
  // first's, so a plan saved before there was one still means the same sounds.
  delete palette.more;
  const beside = join(dirname(file), "more.json");
  if (existsSync(beside)) {
    const { first, cuts, timbres, materials } = JSON.parse(readFileSync(beside, "utf8"));
    for (const [i, cut] of cuts.entries()) {
      palette.cuts[first + i] = cut;
      if (palette.timbres) palette.timbres[first + i] = timbres[i];
    }
    palette.more = { first, count: cuts.length };
    palette.materials.push(...materials);
  }
  return palette;
}

// Coalesce nearby reads. For distant takes, skip the intervening recordings.
// A batch can still open the whole bank once.
export async function openPalette(
  file: string,
  plans?: Plan[],
  palette = readPalette(file),
): Promise<Kit> {
  const src = join(dirname(file), "sounds.opus");
  const index = palette.scene;
  // The short handling sounds are a separate, optional stream so even
  // an older bank or missing supporting recording can play the main edit.
  async function detailBank() {
    if (!index) return;
    try {
      return await samples(join(dirname(file), "details.opus"));
    } catch {
      return undefined;
    }
  }
  if (!plans) {
    const [audio, details] = await Promise.all([samples(src), detailBank()]);
    return { palette, audio, details };
  }
  const used = new Set<number>();
  const sources = plans.flatMap((p) => [
    p,
    ...(p.scene?.parts ?? []).filter((c) => !c.mute).map((c) => c.plan),
  ]);
  for (const plan of sources)
    for (const layer of plan.layers) {
      // A missing optional cut is reported by its voice during mixing. It
      // needn't prevent the rest of a hand-edited arrangement from loading.
      if (palette.cuts[layer.cut]) used.add(layer.cut);
      for (const c of layer.grains?.cuts ?? layer.texture?.pool ?? [])
        if (palette.cuts[c]) used.add(c);
    }
  const recordings = new Map<number, Float32Array | Error>();
  for (const c of used) {
    const entry = palette.recordings?.get(c);
    if (!entry) continue;
    used.delete(c);
    let wave: Float32Array;
    try {
      wave = await samples(entry.file);
      if (!wave.length) throw Error("No audio in " + entry.file);
    } catch (error) {
      // Let another take, or a main sound with an unavailable detail, keep playing.
      recordings.set(c, error instanceof Error ? error : Error(String(error)));
      continue;
    }
    const attack =
      entry.attack === undefined
        ? suggestRegion(wave).accent
        : Math.min(wave.length - 1, Math.max(0, Math.round(entry.attack * RATE)));
    let peak = 0,
      sum = 0;
    for (let i = 0; i < wave.length; i++) {
      if (Math.abs(wave[i]) > Math.abs(wave[peak])) peak = i;
      sum += wave[i] * wave[i];
    }
    palette.cuts[c] = [0, wave.length, attack, attack, peak, Math.sqrt(sum / wave.length)];
    recordings.set(c, wave);
  }
  const more = palette.more;
  if (more)
    await Promise.all(
      [...used]
        .filter((c) => c >= more.first && c < more.first + more.count)
        .map(async (c) => {
          used.delete(c);
          const [start, n] = palette.cuts[c];
          // The same two seconds for the decoder to settle as below
          const from = Math.max(0, start - RATE * 2);
          try {
            const x = await samples(join(dirname(file), "more.opus"), {
              from: from / RATE,
              seconds: (start + n - from) / RATE,
            });
            if (x.length !== start + n - from) throw Error("more.opus ends before this sound");
            recordings.set(c, x.slice(start - from));
          } catch (error) {
            recordings.set(c, error instanceof Error ? error : Error(String(error)));
          }
        }),
    );
  let extra = false;
  if (index)
    for (const c of used)
      if (c >= index.first) {
        used.delete(c);
        extra = true;
      }
  const details = extra ? detailBank() : undefined;
  const spans: { start: number; end: number; cuts: number[] }[] = [];
  const positions = new Map<number, number>();
  let length = 0;
  for (const c of [...used].sort((a, b) => palette.cuts[a][0] - palette.cuts[b][0])) {
    const [start, n] = palette.cuts[c];
    const last = spans.at(-1);
    if (last && start - last.end < 2 * RATE) {
      last.end = Math.max(last.end, start + n);
      last.cuts.push(c);
    } else spans.push({ start, end: start + n, cuts: [c] });
    positions.set(c, length);
    length += n;
  }
  async function read({ start, end }: (typeof spans)[number]) {
    // Let the Opus decoder settle before the requested cut. A one-second
    // seek can leave small history-dependent differences on steady tones.
    const from = Math.max(0, start - RATE * 2);
    const decoded = await samples(src, { from: from / RATE, seconds: (end - from) / RATE });
    const audio = decoded.subarray(start - from);
    if (audio.length !== end - start) throw Error("The sound bank ends before the requested cut");
    return audio;
  }
  if (spans.length === 1) {
    const audio = await read(spans[0]);
    // Do not keep the decoder's pre-roll alive with a short cut.
    return {
      palette,
      audio: audio.buffer.byteLength === audio.byteLength ? audio : audio.slice(),
      offset: spans[0].start,
      recordings,
      details: await details,
    };
  }
  const audio = new Float32Array(length);
  async function load() {
    while (spans.length) {
      const span = spans.pop()!;
      const x = await read(span);
      for (const c of span.cuts) {
        const [start, n] = palette.cuts[c];
        audio.set(x.subarray(start - span.start, start - span.start + n), positions.get(c));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, spans.length) }, load));
  return { palette, audio, positions, recordings, details: await details };
}

export function excerpt(kit: Kit, c: number) {
  const recording = kit.recordings?.get(c);
  if (recording instanceof Error) throw recording;
  if (recording) return recording;
  const [start, n] = kit.palette.cuts[c];
  const index = kit.palette.scene;
  if (index && c >= index.first) {
    const i = start - index.boundary;
    if (!kit.details || i < 0 || i + n > kit.details.length)
      throw Error("Handling recording unavailable");
    return kit.details.subarray(i, i + n);
  }
  const i = kit.positions ? (kit.positions.get(c) ?? -1) : start - (kit.offset ?? 0);
  if (i < 0 || i + n > kit.audio.length)
    throw Error("Open the palette with the edited plan to load this cut");
  return kit.audio.subarray(i, i + n);
}
const step = RATE / fps;
const clamp = (x: number) => Math.max(0, Math.min(x, 1));

// Change length independently of pitch. Progress through the original gesture,
// crossing between overlapping windows. Preserve the attack and release once.
function stretch(x: Float32Array, length: number, seed: number) {
  const expand = length > x.length * 1.35;
  const random = seeded(seed);
  const result = new Float32Array(length);
  const window = Math.min(
    Math.floor(RATE * (expand ? 0.182 : 0.22)),
    Math.floor(length / 2),
    Math.floor(x.length / 2),
  );
  if (window < 4) return x;
  const blend = Math.floor(window * (expand ? 0.55 : 0.25));
  const count = Math.ceil((length - window) / (window - blend));
  let end = 0;
  for (let k = 0; k <= count; k++) {
    // Break up the audible flutter of repeatedly hearing the same little
    // attack at a fixed interval. The ends retain their exact positions.
    const jitter = expand && k && k < count;
    const start = Math.round(
      ((length - window) * (k + (jitter ? 0.5 * (random() - 0.5) : 0))) / count,
    );
    const shift = jitter ? (random() - 0.5) * Math.min(0.52, (3 * window) / x.length) : 0;
    const from = Math.round(
      (x.length - window) *
        (jitter ? Math.min(0.94, Math.max(0.06, k / count + shift)) : k / count),
    );
    const overlap = end - start;
    for (let i = 0; i < overlap; i++) {
      const t = (i + 0.5) / overlap;
      result[start + i] = result[start + i] * Math.sqrt(1 - t) + x[from + i] * Math.sqrt(t);
    }
    result.set(x.subarray(from + overlap, from + window), start + overlap);
    end = start + window;
  }
  return result;
}

// Temper a donor's original crescendo so that changes in the picture can drive
// pressure. Never boost a quiet patch by more than about 9.5 dB.
function level(x: Float32Array, high: number) {
  const n = RATE * 0.04;
  let gain = 1;
  for (let k = 0; k < x.length; k += n) {
    const end = Math.min(x.length, k + n);
    let power = 0;
    for (let j = k; j < end; j++) power += x[j] * x[j];
    const next = Math.min(3, (high / Math.max(1e-6, Math.sqrt(power / (end - k)))) ** 0.65);
    const delta = (next - gain) / (end - k);
    for (let j = k; j < end; j++) {
      x[j] *= gain;
      gain += delta;
    }
  }
}

// For incidental rubbing, a fixed loop repeats every little creak. Pick
// overlapping arcs from several recordings, with pressure driving their
// speed. A half-sine window keeps the power smooth across unrelated arcs.
function brushing(sounds: Float32Array[], gains: number[], layer: Layer, plan: Plan) {
  const random = seeded(layer.texture!.seed);
  const out = new Float32Array(layer.sustain!);
  const stride = Math.min(
    Math.round(0.096 * RATE),
    ...sounds.map((x) => Math.floor((x.length - 2) / (3 * layer.rate))),
  );
  if (stride < 4) return out;
  const window = Float32Array.from({ length: stride * 2 }, (_, i) =>
    Math.sin((Math.PI * i) / (2 * stride)),
  );
  let k = 0;
  for (let j = -stride; j < out.length; j += stride) {
    const pressure = plan.activity?.[Math.floor((j + stride + layer.at) / step)] ?? 0.5;
    const speed = layer.rate * (0.74 + 0.28 * pressure + 0.2 * random());
    const x = sounds[k];
    const offset = random() * Math.max(0, x.length - 2 - window.length * speed);
    const gain = gains[k] * (0.72 + 0.45 * random());
    for (let i = Math.max(0, -j); i < window.length && j + i < out.length; i++) {
      const point = offset + i * speed;
      const index = Math.floor(point);
      const value = x[index] + (x[index + 1] - x[index]) * (point - index);
      out[j + i] += value * window[i] * gain;
    }
    if (sounds.length > 1 && random() > 0.68)
      k = (k + 1 + Math.floor(random() * (sounds.length - 1))) % sounds.length;
  }
  return out;
}

// Maintain one moving playhead, even while pressure goes to zero. Preserve
// complete stretches at their natural speed and only crossfade at a seam.
// The next overlap enters at a different point inside the recording.
function continuous(x: Float32Array, layer: Layer, plan: Plan, kit: Kit) {
  const { seed, variation, pool } = layer.texture!;
  const random = seeded(seed);
  // Match the energy of adjacent field recordings before overlapping.
  // The dry mix will be normalized and staged once for the whole shot.
  const sounds = [x, ...(pool ?? []).filter((c) => c !== layer.cut).map((c) => excerpt(kit, c))];
  const rms =
    sounds.length === 1
      ? [1]
      : sounds.map((y) => Math.sqrt(y.reduce((s, v) => s + v * v, 0) / y.length) || 1);
  const gains = rms.map((a) => Math.max(0.2, Math.min(5, rms[0] / a)));
  if (layer.texture!.brush) return brushing(sounds, gains, layer, plan);
  const result = new Float32Array(layer.sustain!);
  const overlap = Math.min(
    ...sounds.map((y) => Math.floor(y.length * 0.24)),
    Math.round(RATE * (variation ? 0.21 : 0.62)),
  );
  if (overlap < 2) return result;
  const read = (k: number, p: number) => {
    const i = Math.floor(p),
      y = sounds[k];
    return (y[i] + (y[i + 1] - y[i]) * (p - i)) * gains[k];
  };
  let current = 0,
    pos = 0,
    speed = layer.rate;
  let incoming = 1 % sounds.length;
  const begin = () =>
    Math.floor(
      random() * (sounds[incoming].length - 1 - overlap) * (sounds.length === 1 ? 0.42 : 0.13),
    );
  let next = begin();
  let seam = x.length - 1 - overlap;
  for (let j = 0; j < result.length; j += step) {
    const frame = Math.floor((j + layer.at) / step);
    const activity = plan.activity?.[frame] ?? 0.5;
    const target = layer.rate * (1 + variation * (activity - 0.5));
    const delta = (target - speed) / step;
    const end = Math.min(result.length, j + step);
    for (let i = j; i < end; i++) {
      let v = read(current, pos);
      if (pos >= seam) {
        const fraction = (pos - seam) / overlap;
        v = v * Math.sqrt(1 - fraction) + read(incoming, next + pos - seam) * Math.sqrt(fraction);
      }
      result[i] = v * Math.min(1, i / (0.016 * RATE));
      speed += delta;
      pos += speed;
      if (pos >= seam + overlap) {
        current = incoming;
        incoming = (incoming + 1) % sounds.length;
        pos = (next + pos - seam) % (sounds[current].length - 1);
        next = begin();
        seam = sounds[current].length - 1 - overlap;
      }
    }
  }
  return result;
}

// One pressure-controlled voice for a whole pour. Excite the container with
// the same irregular impulses as the grains. The tiny recordings preserve
// differences in surface, while the container has a much steadier pitch.
function scatter(plan: Plan, at: number, g: NonNullable<Layer["grains"]>, kit: Kit) {
  const rand = seeded(g.seed);
  const x = new Float32Array(Math.max(0, plan.frames * step - at));
  const samples = g.cuts.map((c) => {
    const [, , attack, , , high] = kit.palette.cuts[c];
    return { wave: excerpt(kit, c).subarray(attack), high: Math.max(high, 0.001) };
  });
  const spacing = RATE / Math.max(0.01, Math.min(2000, g.density));
  const span = Math.max(8, Math.min(0.03, g.decay) * RATE);
  const loss = Math.exp(-1 / span);
  const ring = Math.exp(-1 / (span * 1.08));
  const brightness = clamp(g.vessel / 6200);
  for (let j = 0; j < x.length; j += spacing * (0.1 + 1.8 * rand())) {
    const power = plan.activity?.[Math.floor((j + at) / step)] ?? 1;
    if (rand() > power) continue;
    const { wave, high } = samples[Math.floor(rand() * samples.length)];
    const start = Math.floor(j);
    const rate = (0.8 + 0.8 * rand()) * Math.min(2.5, Math.sqrt(250 / span));
    const offset = Math.floor(35 * rand());
    const n = Math.min(
      x.length - start,
      Math.floor((wave.length - offset - 1) / rate),
      Math.floor(6 * span),
    );
    const gain = 0.17 * power * (0.3 + rand() ** 2);
    const freq = (2 * Math.PI * g.vessel * (0.75 + 0.5 * rand())) / RATE;
    const pole = 2 * ring * Math.cos(freq);
    let filtered = 0;
    let prev = 0,
      now = (0.09 + 0.28 * brightness * brightness) * Math.sin(freq),
      env = 1;
    for (let i = 0; i < n; i++) {
      const u = offset + i * rate,
        k = Math.floor(u);
      const grain = wave[k] + (wave[k + 1] - wave[k]) * (u - k);
      const value = grain / high;
      filtered += (0.17 + 0.35 * brightness) * (value - filtered);
      const tap = value - filtered * (0.4 + 0.56 * brightness);
      x[start + i] += gain * (env * tap * Math.min(1, i / 14) + now);
      const z = pole * now - ring * ring * prev;
      prev = now;
      now = z;
      env *= loss;
    }
  }
  return x;
}

// Feed the *recorded* first movement into three damped resonators. A
// different contact excites different modes even on the same material.
function surface(x: Float32Array, at: number, params: ResponseModes) {
  const decay = Math.min(250, Math.max(3, params[3])) * 0.001;
  const length = Math.round(RATE * (0.056 + decay * 5));
  const out = new Float32Array(at + length);
  const rise = Math.round(0.046 * RATE);
  for (let k = 0; k < 3; k++) {
    const r = Math.exp(-(1 + 0.34 * k) / (RATE * decay)),
      omega = (2 * Math.PI * params[k]) / RATE;
    const a = 2 * r * Math.cos(omega),
      b = r * r;
    const scale = (1 - r) * [1, 0.66, 0.43][k];
    let y1 = 0,
      y2 = 0;
    for (let i = 0; i < length; i++) {
      const drive = i < rise ? (x[at + i] ?? 0) * (1 - i / rise) ** 2 : 0;
      const y = a * y1 - b * y2 + drive * scale;
      y2 = y1;
      y1 = y;
      out[at + i] += y;
    }
  }
  return out;
}

function schedule(layer: Layer, kit: Kit) {
  const { rate, at, cut } = layer;
  const [, , attack, load, peak] = kit.palette.cuts[cut];
  if (!(rate > 0) || !Number.isFinite(rate)) throw Error("Expected a positive playback rate");
  const anchor = { start: 0, peak, load, attack }[layer.anchor ?? "attack"];
  const accent = Math.round(anchor / rate);
  const from = Math.max(0, Math.floor((at - accent) / step));
  return { layer, from, anchor, accent };
}

function voice(
  { layer, from, anchor, accent }: ReturnType<typeof schedule>,
  plan: Plan,
  kit: Kit,
  bus?: Float32Array,
): Heard | undefined {
  const { at, cut, body, room, pressure, sustain } = layer;
  const rate = layer.texture ? 1 : layer.rate;
  const [, n, , , , high] = kit.palette.cuts[cut];
  let x = layer.grains ? scatter(plan, at, layer.grains, kit) : excerpt(kit, cut);
  if (layer.resonance) x = surface(x, anchor, layer.resonance);
  else if (layer.texture && sustain) {
    x = continuous(x, layer, plan, kit);
    if (layer.heat) heat(x, layer);
    if (layer.drive) drive(x, layer, plan);
    if (layer.follow) level(x, high);
  } else if (sustain) {
    const goal = Math.max(1, Math.round(sustain * rate));
    const length = goal + anchor;
    if (Math.abs(length - n) > n * 0.1) {
      const body = stretch(x.subarray(anchor), goal, at + cut);
      const fitted = new Float32Array(anchor + body.length);
      fitted.set(x.subarray(0, anchor));
      fitted.set(body, anchor);
      x = fitted;
    } else x = x.slice();
    level(x, high);
  }
  const count = accent + Math.ceil((x.length - anchor) / rate);
  const sound = new Float32Array(bus ? count : count * 2);
  const ring =
    body &&
    excite({
      seed: at,
      impact: 1,
      body: 0.42,
      grit: 0.14,
      decay: 0.023,
      hz: 1500,
      resonance: body,
    })({}, count);
  // Two short, damped modes on the actual contact. A heavy object has
  // a lower, longer body. Force controls how hard that body is excited.
  const p = plan.placement;
  const mass =
    p &&
    !layer.resonance &&
    !layer.follow &&
    !layer.grains &&
    layer.anchor !== "start" &&
    !["flow", "drip", "scatter", "burst", "sweep"].includes(plan.action)
      ? p.weight
      : 0;
  const baseHz = 75 + 210 * (1 - mass) ** 1.65;
  const size = mass * mass * (p?.force ?? 0) * high;
  const fall = Math.exp(-1 / (RATE * (0.013 + 0.056 * mass)));
  const fundamental = 2 * fall * Math.cos((2 * Math.PI * baseHz) / RATE);
  const overtone = 2 * fall * Math.cos((2 * Math.PI * baseHz * 2.23) / RATE);
  let prev = 0,
    f = size * 1.5 * Math.sin((2 * Math.PI * baseHz) / RATE);
  let last = 0,
    h = size * 0.72 * Math.sin((2 * Math.PI * baseHz * 2.23) / RATE);
  let low = 0;
  for (let i = 0; i < count; i++) {
    // Center interpolation on the original marker, including for rates
    // with a fractional lead-in. Do not blend the attack into the lead-in.
    const u = Math.max(0, anchor + (i - accent) * rate);
    const j = Math.floor(u);
    const left = x[j] ?? 0;
    const right = j + 1 === anchor && i < accent ? left : (x[j + 1] ?? 0);
    let y = left + (right - left) * (u - j);
    if (p) {
      low += 0.065 * (y - low);
      y += low * (p.weight - 0.5) * 1.35;
    }
    if (size && i >= accent && i - accent < 0.35 * RATE) {
      y += f + h;
      const a = fundamental * f - fall * fall * prev,
        b = overtone * h - fall * fall * last;
      prev = f;
      f = a;
      last = h;
      h = b;
    }
    const tail = Math.min(1, (count - i) / (RATE * (layer.follow ? 0.115 : 0.03)));
    const t = (i - accent) / RATE;
    const weight = pressure
      ? Math.min(clamp(1 + t / 0.07), clamp((pressure - t) / (pressure * 0.65)))
      : 1;
    const impact = ring && i >= accent ? ring() * high * 4 : 0;
    const value = (y + impact) * tail * weight;
    if (bus) sound[i] = value;
    else sound[2 * i] = sound[2 * i + 1] = value;
  }
  const end = Math.min(plan.frames, Math.ceil((at - accent + count) / step) + (room ? 6 : 0));
  const gain = 10 ** (layer.db / 20) / (layer.grains ? 0.15 : Math.max(high, 1e-5));
  const volume = Array.from(
    { length: Math.max(0, end - from) },
    (_, k) => gain * (layer.follow ? (plan.activity?.[from + k] ?? 1) : 1),
  );
  if (bus) {
    // Staging happens once, after level matching. Sum the mono voices in
    // the same order, with the same interpolation and edge ramps as mixer().
    const start = at - accent;
    const delay = start - from * step;
    const edge = 0.012 * RATE;
    const rise = Math.max(0, Math.min(edge, accent, at - from * step));
    const total = Math.min(count, bus.length - start);
    for (const [k, v] of volume.entries()) {
      const frame = (k + from) * step;
      const next = volume[k + 1] ?? v;
      const lo = Math.max(0, start - frame),
        hi = Math.min(step, start + total - frame);
      for (let j = lo; j < hi; j++) {
        const i = frame + j - start;
        const amp =
          (v + ((next - v) * j) / step) *
          Math.min(1, rise ? (i + Math.min(0, delay)) / rise : 1, (total - i) / edge);
        bus[frame + j] += sound[i] * amp;
      }
    }
    return;
  }
  return {
    kind: "sound",
    from,
    sound,
    ended: true,
    volume,
    controls: room ? Array(volume.length).fill({ space: { room } }) : undefined,
    props: { src: String(cut), align: { at: at - from * step, accent } },
  };
}

// Complementary bands preserve the attack and sum to the dry signal for
// a flat profile. Apply before loudness matching and spatial placement.
function color(sound: Float32Array, bands: number[]) {
  if (bands.length !== 8 || !bands.every(Number.isFinite)) return;
  const gain = bands.map((db) => 10 ** (Math.min(12, Math.max(-12, db)) / 20));
  const edges = [220, 400, 700, 1230, 2160, 3800, 6650];
  const poles = edges.map((f) => 1 - Math.exp((-2 * Math.PI * f) / RATE));
  const states = new Float64Array(edges.length);
  const steps = edges.map((_, i) => gain[i] - gain[i + 1]);
  for (let i = 0; i < sound.length; i++) {
    const x = sound[i];
    let value = x * gain[7];
    for (let k = 0; k < states.length; k++) {
      states[k] += (x - states[k]) * poles[k];
      value += steps[k] * states[k];
    }
    sound[i] = value;
  }
}

// Schedule small records first. Only materialize audio buffers while a
// voice is active, even when there are thousands of edits in one track.
export function perform(plan: Plan, kit: Kit) {
  const sound = new Float32Array(plan.frames * step);
  const voices = plan.layers.map((l) => schedule(l, kit)).sort((a, b) => a.from - b.from);
  if (plan.placement) {
    for (const v of voices) if (v.from < plan.frames) voice(v, plan, kit, sound);
  } else {
    const mix = mixer(fps);
    let next = 0,
      live: Heard[] = [];
    for (let i = 0; i < plan.frames; i++) {
      while (next < voices.length && voices[next].from <= i)
        live.push(voice(voices[next++], plan, kit)!);
      live = live.filter((h) => i < h.from + h.volume.length);
      if (!live.length) continue;
      const [left, right] = mix(i, live);
      for (let k = 0; k < step; k++) sound[i * step + k] = (left[k] + right[k]) * 0.5;
    }
  }
  if (plan.tone) color(sound, plan.tone);
  let peak = 0;
  for (const v of sound) peak = Math.max(peak, Math.abs(v));
  if (peak) {
    // Loudness in two identical channels. A sub-400 ms shot has no
    // complete BS.1770 block, so fall back to a conservative peak.
    const level = loudness([sound]) + 10 * Math.log10(2);
    const gain = Number.isFinite(level)
      ? Math.min(0.91 / peak, 10 ** ((-26 - level) / 20))
      : 0.5 / peak;
    for (let i = 0; i < sound.length; i++) sound[i] *= gain;
  }
  return sound;
}

// Existing plans stay mono. A staged take retains the two listening channels
// all the way to the WAV and audition page.
function renderVoice(plan: Plan, kit: Kit) {
  const p = plan.placement;
  function shifted(channels: Float32Array[]) {
    const n = Math.round(plan.offset ?? 0);
    for (const ch of channels) {
      if (n > 0) ch.copyWithin(n, 0).fill(0, 0, n);
      else if (n < 0) ch.copyWithin(0, -n).fill(0, Math.max(0, ch.length + n));
    }
    return channels;
  }
  if (!p) return shifted([perform(plan, kit)]);
  const layers = plan.layers.map((layer) => {
    const [, , attack, load] = kit.palette.cuts[layer.cut];
    const contact =
      !layer.follow && !layer.grains && layer.anchor !== "start" && plan.action !== "sweep";
    // Align the first substantial sound when a donor has a soft lead-in.
    const anchor = layer.anchor ?? (contact && load - attack <= 0.32 * RATE ? "load" : "attack");
    const rate = layer.rate * (contact ? 2 ** ((0.45 - p.weight) * 0.32) : 1);
    return { ...layer, anchor, room: undefined, rate };
  });
  const dry = perform({ ...plan, layers }, kit);
  return shifted(place(dry, p));
}

export type Stem = {
  name: string;
  role: string;
  gainDb: number;
  part?: number;
  channels: Float32Array[];
};

// Render each source at its own listening position and level. Apply only
// one ceiling to the combined mix and the exported stems. Their sum thus
// recreates the mix, even when a loud transient needed headroom.
export function renderTrack(plan: Plan, kit: Kit, stems?: Stem[], notes?: string[]) {
  const scene = plan.scene;
  if (!scene && !stems) return renderVoice(plan, kit);
  const channels = plan.placement ? 2 : 1;
  const n = plan.frames * step;
  const mix = Array.from({ length: channels }, () => new Float32Array(n));
  let peak = 0.94;
  function add(edit: Plan, role: string, gainDb: number, part?: number) {
    const voice = renderVoice(edit, kit);
    const gain = 10 ** (gainDb / 20);
    const tracks: Float32Array[] = [];
    for (let c = 0; c < channels; c++) {
      const src = voice[c] ?? voice[0];
      const track = stems ? new Float32Array(n) : undefined;
      const out = mix[c];
      const count = Math.min(n, src.length);
      for (let i = 0; i < count; i++) {
        const y =
          gain * (channels === 1 && voice.length === 2 ? (src[i] + voice[1][i]) * 0.5 : src[i]);
        out[i] += y;
        // Phase cancellation in the sum can hide an overloaded stem.
        if (Math.abs(y) > peak) peak = Math.abs(y);
        if (track) track[i] = y;
      }
      if (track) tracks.push(track);
    }
    stems?.push({ name: edit.name, role, gainDb, part, channels: tracks });
  }
  if (!scene?.muteFocus) add(plan, "Focus", scene?.focusDb ?? 0);
  for (const [i, part] of (scene?.parts ?? []).entries()) {
    if (part.mute) continue;
    try {
      add(part.plan, part.role, part.gainDb, i);
    } catch (e) {
      notes?.push(part.role + " · " + (e instanceof Error ? e.message : String(e)));
    }
  }
  for (const ch of mix) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak > 0.94) {
    const gain = 0.94 / peak;
    for (const ch of [...mix, ...(stems ?? []).flatMap((s) => s.channels)])
      for (let i = 0; i < n; i++) ch[i] *= gain;
  }
  return mix;
}
