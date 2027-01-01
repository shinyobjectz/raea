// A small, self-contained instrument. Fitting lives in edit/fragments.ts.
// Audio is signed logarithmic 8-bit mono at half the mix rate.
export type Fragment = {
  /** Original start in samples at 48 kHz. Sampling the bank needs no file. */
  at: number;
  pcm: string;
  scale: number;
  activity: number;
  rise: number;
  variation: number;
  brightness: number;
};
export type Fragments = {
  pieces: Fragment[];
  /** Counts of transitions observed at a 60 ms hop. Omit for single contacts. */
  next?: number[][];
  contact?: boolean;
};

const unit = (x: number) => Math.max(0, Math.min(1, x));
const decoded = new WeakMap<Fragments, Float32Array[]>();
function samples(bank: Fragments) {
  let buffers = decoded.get(bank);
  if (!buffers) {
    buffers = bank.pieces.map(({ pcm, scale }) => {
      const bytes = atob(pcm),
        x = new Float32Array(bytes.length);
      for (let i = 0; i < x.length; i++) {
        const q = (bytes.charCodeAt(i) << 24) >> 24;
        x[i] = (scale * Math.sign(q) * Math.expm1((Math.abs(q) * Math.log(256)) / 127)) / 255;
      }
      return x;
    });
    decoded.set(bank, buffers);
  }
  return buffers;
}
function read(x: Float32Array, at: number) {
  const i = Math.floor(at);
  return x[i] + ((x[i + 1] ?? 0) - x[i]) * (at - i);
}

// Local regression over the fitted prototypes. The distribution predicts
// colour and fluctuation as well as the next fragment to perform.
function controller({ pieces, next }: Fragments, random: () => number) {
  const weights = new Float64Array(pieces.length),
    history: number[] = [];
  let last = 0;
  return (speed: number, force: number, flex: number) => {
    const activity = unit(0.7 * speed + 0.25 * force),
      rise = history.length ? Math.max(-1, Math.min(1, 2 * (activity - last))) : 0,
      row = next?.[history[0]];
    last = activity;
    let total = 0,
      colour = 0,
      variation = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const distance =
        5 * (activity - p.activity) ** 2 +
        1.3 * (p.rise - rise) ** 2 +
        2 * (p.variation - unit(0.38 * flex)) ** 2;
      const w = history.includes(i) ? 0 : Math.exp(-distance) * Math.sqrt(1 + (row?.[i] ?? 0));
      total += weights[i] = w;
      colour += w * p.brightness;
      variation += w * p.variation;
    }
    let pick = random() * total,
      id = 0;
    while (id < weights.length - 1 && (pick -= weights[id]) >= 0) id++;
    history.unshift(id);
    history.length = Math.min(history.length, 4, Math.floor(pieces.length / 2));
    // Bias the playback rate toward the predicted colour. Lengthen the
    // crossfade on steady passages. Contacts start at the fitted attack.
    const rate =
      0.88 + 0.14 * unit(speed) + 0.13 * (colour / total - pieces[id].brightness) + 0.05 * random();
    const hop = 0.4 + (0.12 * variation) / total + 0.06 * random();
    return { id, rate, hop };
  };
}

/** Per-mount transport. Decoded audio can be shared, phase and history cannot. */
export function fragmentVoice(bank: Fragments, random: () => number, seed: number) {
  if (!bank.pieces?.length) return;
  let buffers: Float32Array[];
  try {
    buffers = samples(bank);
  } catch {
    // A damaged optional sample should leave the underlying synthesis usable.
    return;
  }
  if (buffers.some((x) => x.length < 2)) return;
  let step = 0,
    speed = 0,
    force = 0,
    flex = 0;
  function drive(motion: number, pressure: number, bend: number, folding: number) {
    speed = motion;
    force = pressure;
    step = 0.5 * Math.max(0.125, bend);
    flex = folding;
  }
  if (bank.contact) {
    // Successive seeds walk through different takes without sharing mutable
    // state across mounts. Rank by activity for the actual contact strength.
    const take = (((Math.trunc(seed) - 1) % buffers.length) + buffers.length) % buffers.length;
    const rate = 0.975 + 0.05 * random();
    let x: Float32Array | undefined,
      at = 0,
      gain = 0;
    return {
      drive,
      emit() {
        if (!x) {
          const target = unit(0.7 * speed + 0.25 * force);
          const error = (i: number) => Math.abs(bank.pieces[i].activity - target);
          const order = buffers.map((_, i) => i).sort((i, j) => error(i) - error(j));
          x = buffers[order[take]];
          gain = force * Math.sqrt(speed);
        }
        if (at >= x.length) return 0;
        const y = read(x, at) * gain;
        at += step * rate;
        return y;
      },
    };
  }
  // Overlap-add with equal-power normalization. Each placement advances
  // by a fraction of its own duration, independently of frame boundaries.
  const select = controller(bank, random);
  const active: { x: Float32Array; at: number; rate: number }[] = [];
  let until = 0,
    first = true;
  return {
    drive,
    emit() {
      if (until <= 0) {
        const { id, rate, hop } = select(speed, force, flex),
          x = buffers[id];
        // Enter the first window at its centre, with the next already fading in.
        active.push({ x, at: first ? x.length * 0.5 : 0, rate });
        if (first) {
          first = false;
          until = (0.12 * x.length) / rate;
        } else until += (hop * x.length) / rate;
      }
      let y = 0,
        weight = 0;
      for (let i = active.length - 1; i >= 0; i--) {
        const voice = active[i],
          { x, at } = voice;
        const t = at / x.length,
          w = (4 * t * (1 - t)) ** 2;
        y += w * read(x, at);
        weight += w * w;
        voice.at += step * voice.rate;
        if (voice.at >= x.length) active.splice(i, 1);
      }
      until -= step;
      return y / Math.sqrt(0.001 + weight);
    },
  };
}
