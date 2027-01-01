/** Time-varying inserts and sends for score parts, buses and the final output.
 *  All timing goes onto the audio clock. No timer is needed during a render. */
export type MixLane = {
  /** A part id, its shared bus, or "master". */
  target: string;
  effect: string;
  clock?: "beats" | "seconds";
  points?: readonly (readonly [number, number])[];
  shape?: "linear" | "smooth" | "hold";
  /** Depth multiplier. With no points this is a static insert. */
  amount?: number;
  enabled?: boolean;
};
export type MixTime = {
  bpm: number;
  seconds: number;
  /** Audio context time when transport starts, and initial position in the piece. */
  start?: number;
  offset?: number;
  /** Schedule additional passes in advance for looping auditions. */
  repeats?: number;
};
export type MixInsert = (
  input: AudioNode,
  output: AudioNode,
  automate: (parameter: AudioParam, map?: (depth: number) => number) => void,
  time: MixTime,
) => void | (() => void);

const clip = (n: number) => Math.max(0, Math.min(1, n));
function handles(lane: MixLane, bpm: number) {
  const unit = lane.clock === "seconds" ? 1 : 60 / bpm;
  const points = new Map<number, number>();
  for (const [at, n] of lane.points ?? [])
    if (Number.isFinite(at) && Number.isFinite(n)) points.set(at * unit, n);
  return [...points].sort((a, b) => a[0] - b[0]);
}
function readCurve(lane: MixLane, knots: number[][], t: number) {
  if (lane.enabled === false) return 0;
  const amount = lane.amount ?? 1;
  if (!knots.length) return clip(amount);
  const i = knots.findIndex((x) => x[0] > t);
  if (i < 0) return clip(knots[knots.length - 1][1] * amount);
  if (!i) return clip(knots[0][1] * amount);
  const [a, left] = knots[i - 1],
    [b, right] = knots[i];
  const f = (t - a) / (b - a);
  const w = lane.shape === "hold" ? 0 : lane.shape === "smooth" ? f * f * (3 - 2 * f) : f;
  return clip((left + (right - left) * w) * amount);
}
/** Sample the same envelope that controls the audio. Picture time is in seconds. */
export function mixAmount(lane: MixLane, seconds: number, bpm = 120) {
  return readCurve(lane, handles(lane, bpm), seconds);
}

type Control = { param: AudioParam; map: (x: number) => number };
function schedule(lane: MixLane, controls: Control[], time: MixTime, change?: number) {
  const { bpm, seconds, offset = 0, start = 0, repeats = 0 } = time;
  if (!controls.length || seconds <= 0) return;
  const keys = handles(lane, bpm);
  const begin = Math.max(start, change ?? start);
  const pos = (offset + begin - start) % seconds;
  const value = (t: number) => readCurve(lane, keys, t);
  const put = (v: number, t: number, first = false) => {
    for (const { param, map } of controls) {
      if (first) param.setValueAtTime(map(v), t);
      else param.linearRampToValueAtTime(map(v), t);
    }
  };
  for (const { param } of controls) {
    if (change !== undefined && begin > start) {
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(begin);
      else {
        const v = param.value;
        param.cancelScheduledValues(begin);
        param.setValueAtTime(v, begin);
      }
    } else param.cancelScheduledValues(begin);
  }
  // Interpolate normalized depths before mapping to frequency, gain or send level.
  // Bound interpolation error by the change in depth, regardless of track length.
  let at = begin;
  for (let pass = 0; pass <= repeats; pass++) {
    const from = pass ? 0 : pos;
    const blend = Math.min(seconds - from, pass || change !== undefined ? 0.006 : 0);
    let a = from + blend;
    put(value(a), at + blend, blend === 0);
    for (const b of [...keys.map((k) => k[0]).filter((t) => t > a && t < seconds), seconds]) {
      const x = value(a),
        y = value(b);
      if (lane.shape === "hold") {
        put(x, at + Math.max(a, b - 0.004) - from);
        put(y, at + b - from);
      } else {
        const steps = Math.max(
          1,
          Math.ceil(Math.abs(y - x) * 32),
          lane.shape === "smooth" && x !== y ? 12 : 1,
        );
        for (let j = 1; j <= steps; j++) {
          const t = a + ((b - a) * j) / steps;
          put(value(t), at + t - from);
        }
      }
      a = b;
    }
    at += seconds - from;
  }
}

// A deterministic stereo room with a little pre-delay. Cache per context.
const rooms = new WeakMap<BaseAudioContext, AudioBuffer>();
function chamber(ctx: BaseAudioContext) {
  const cached = rooms.get(ctx);
  if (cached) return cached;
  const ir = ctx.createBuffer(2, Math.round(ctx.sampleRate * 2.75), ctx.sampleRate);
  let state = 54127;
  for (let c = 0; c < 2; c++) {
    const a = ir.getChannelData(c);
    let sum = 0;
    for (let j = 0; j < a.length; j++) {
      const t = j / ctx.sampleRate - 0.033;
      if (t < 0) continue;
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      a[j] = (state / 2147483648 - 1) * Math.exp(-2.34 * t) * Math.min(1, t * 48);
      sum += a[j] * a[j];
    }
    const scale = 1.48 / Math.sqrt(sum);
    for (let j = 0; j < a.length; j++) a[j] *= scale;
  }
  rooms.set(ctx, ir);
  return ir;
}

function insert(
  name: string,
  ctx: BaseAudioContext,
  input: AudioNode,
  out: AudioNode,
  control: (param: AudioParam, map?: (v: number) => number) => void,
  time: MixTime,
) {
  const gain = (src: AudioNode, value: number) => {
    const n = ctx.createGain();
    n.gain.value = value;
    src.connect(n);
    return n;
  };
  const filter = (src: AudioNode, type: BiquadFilterType, hz: number, q = 0) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    src.connect(node);
    return node;
  };
  const dry = gain(input, 1);
  dry.connect(out);
  const blend = (src: AudioNode, weight = (x: number) => x, cut = 1) => {
    const wet = gain(src, 0);
    wet.connect(out);
    control(wet.gain, weight);
    control(dry.gain, (x) => 1 - cut * weight(x));
  };
  switch (name) {
    case "lowpass":
    case "highpass": {
      const high = name === "highpass";
      const node = filter(input, name, high ? 25 : 19000, 2);
      control(node.frequency, (x) => (high ? 24 * 90 ** x : 19000 * 0.012 ** x));
      blend(node, (x) => Math.min(1, 5 * x));
      break;
    }
    case "drive": {
      const shaper = ctx.createWaveShaper(),
        curve = new Float32Array(32769);
      for (let j = 0; j < curve.length; j++) {
        const x = j / 16384 - 1;
        curve[j] = Math.tanh(17 * x + 0.16 * x * x) * 0.153;
      }
      shaper.curve = curve;
      shaper.oversample = "2x";
      filter(input, "highpass", 48).connect(shaper);
      blend(filter(shaper, "lowpass", 10500), (x) => x, 0.83);
      break;
    }
    case "echo":
    case "reverb": {
      // Automate the send, so closing it lets notes already in the room decay.
      const send = gain(input, 0);
      control(send.gain, (x) => x * (name === "echo" ? 0.9 : 1.18));
      control(dry.gain, (x) => 1 - x * (name === "echo" ? 0.22 : 0.52));
      const clean = filter(filter(send, "highpass", 235), "lowpass", 7800);
      if (name === "reverb") {
        const room = ctx.createConvolver();
        room.normalize = false;
        room.buffer = chamber(ctx);
        clean.connect(room).connect(out);
      } else {
        const beat = 60 / time.bpm;
        for (const [d, level, pan] of [
          [0.75, 0.96, -0.64],
          [1.5, 0.68, 0.74],
          [2.25, 0.45, -0.51],
          [3, 0.29, 0.55],
          [3.75, 0.18, -0.25],
        ]) {
          const delay = ctx.createDelay(d * beat + 0.1);
          delay.delayTime.value = d * beat;
          const side = ctx.createStereoPanner();
          side.pan.value = pan;
          clean.connect(delay);
          gain(delay, level).connect(side).connect(out);
        }
      }
      break;
    }
    case "gate": {
      // An audio-rate subdivision, phase-locked on seek as well as on a fresh start.
      const unit = 60 / time.bpm / 2;
      const buf = ctx.createBuffer(1, 1024, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const x = i / data.length;
        data[i] = -clip(Math.min((x - 0.38) / 0.095, (1 - x) / 0.075)) * 0.99;
      }
      const osc = ctx.createBufferSource();
      osc.buffer = buf;
      osc.loop = true;
      osc.playbackRate.value = buf.duration / unit;
      const mod = gain(osc, 0);
      mod.connect(dry.gain);
      control(mod.gain);
      osc.start(time.start ?? 0, (((time.offset ?? 0) % unit) / unit) * buf.duration);
      return () => osc.stop();
    }
    case "width": {
      const mono = gain(input, 1);
      mono.channelCount = 1;
      mono.channelCountMode = "explicit";
      const side = gain(input, 1);
      gain(mono, -1).connect(side);
      const add = gain(side, 0);
      control(add.gain, (x) => x * 1.25);
      add.connect(out);
      break;
    }
    case "dip":
      control(dry.gain, (x) => (1 - x) ** 1.65);
      break;
    // Unrecognized inserts are dry so experiments can share a score safely.
  }
}

/** Part inserts precede bus inserts. The master receives the combined buses.
 *  Return the input node for a part or stem. Slots keep their written order. */
export function mixRack(
  ctx: BaseAudioContext,
  out: AudioNode,
  lanes: readonly MixLane[],
  time: MixTime,
  custom: Record<string, MixInsert> = {},
) {
  const slots: Control[][] = lanes.map(() => []);
  const cleanup: (() => void)[] = [];
  const bypass = ctx.createGain(),
    wet = ctx.createGain(),
    sum = ctx.createGain();
  bypass.gain.value = 0;
  wet.gain.value = 1;
  bypass.connect(out);
  wet.connect(out);
  const chain = (start: AudioNode, label: string, end: AudioNode) => {
    let n = start;
    lanes.forEach((lane, i) => {
      if (lane.target !== label) return;
      const next = ctx.createGain();
      const bind = (param: AudioParam, map = (x: number) => x) => slots[i].push({ param, map });
      const dispose = Object.hasOwn(custom, lane.effect)
        ? custom[lane.effect](n, next, bind, time)
        : insert(lane.effect, ctx, n, next, bind, time);
      if (dispose) cleanup.push(dispose);
      schedule(lane, slots[i], time);
      n = next;
    });
    n.connect(end);
  };
  chain(sum, "master", wet);
  const groups = new Map<string, GainNode>(),
    sources = new Map<string, GainNode>();
  function input(bus = "", part = "") {
    const key = JSON.stringify([bus, part]);
    const found = sources.get(key);
    if (found) return found;
    const feed = ctx.createGain();
    sources.set(key, feed);
    feed.connect(bypass);
    let dest = sum;
    if (bus && bus !== "master") {
      if (!groups.has(bus)) {
        const group = ctx.createGain();
        groups.set(bus, group);
        chain(group, bus, sum);
      }
      dest = groups.get(bus)!;
    }
    if (part && part !== bus && part !== "master") chain(feed, part, dest);
    else feed.connect(dest);
    return feed;
  }
  return {
    input,
    /** Live edits keep the current delay and room tails intact. Rebuild to move an insert. */
    edit(index: number, lane: MixLane, at = ctx.currentTime) {
      if (slots[index]) schedule(lane, slots[index], time, at);
    },
    bypass(on: boolean, at = ctx.currentTime, fade = 0.006) {
      for (const [n, x] of [
        [bypass, Number(on)],
        [wet, Number(!on)],
      ] as const) {
        if (fade > 0) n.gain.setTargetAtTime(x, at, fade);
        else n.gain.setValueAtTime(x, at);
      }
    },
    dispose() {
      for (const f of cleanup) f();
      for (const node of [...sources.values(), ...groups.values(), wet, bypass, sum])
        node.disconnect();
    },
  };
}
