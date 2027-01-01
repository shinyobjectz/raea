// The film's sound, mixed a frame at a time: every sound on its sample at its volume, voices at one level, music under them.
// A render brings the whole to one loudness; a live window plays the same mix as it goes.
import { RATE } from "./edit/cut.ts";
import { samples } from "./ffmpeg.ts";
import { excite, isFoley, perspective } from "./foley";
import { type Music, played } from "./music";
import type { Heard, SoundProps } from "./scene";

export { RATE };
const whole = new Map<string, Promise<Float32Array>>(),
  evens = new Map<string, number>();
const open = (src: string, from = 0, seconds?: number) =>
  samples(src, { channels: 2, from, seconds });
/** Delay the file, or start partway through it when its accent comes later than the event. */
const offset = ({ align }: SoundProps) => (align ? Math.round(align.at - (align.accent ?? 0)) : 0);
/** All of a sound, kept: what a game may play at any moment. */
export const load = (src: string | Music) =>
  typeof src !== "string" ? played(src) : (whole.get(src) ?? whole.set(src, open(src)).get(src)!);
/** Gets a sound ready: all of it, or only the seconds a film is known to play. */
export async function ready(h: Heard, seconds?: number) {
  if (isFoley(h.props.src)) {
    // No file to prepare. Each mixer synthesizes its own performance as frames arrive.
    h.sound = new Float32Array(0);
    return;
  }
  const s = h.props.stretch;
  if (s) {
    const key = `${h.props.src} ${s.whole}`,
      all =
        whole.get(key) ??
        whole
          .set(
            key,
            open(h.props.src as string, s.whole[0] / RATE, (s.whole[1] - s.whole[0]) / RATE),
          )
          .get(key)!,
      sound = await all;
    h.even = evens.get(key) ?? evens.set(key, evened(sound)).get(key)!;
    h.sound = sound.subarray((s.from - s.whole[0]) * 2, (s.to - s.whole[0]) * 2);
    return;
  }
  const { src, start = 0 } = h.props,
    part = typeof src === "string" && seconds && !h.props.loop,
    all = part
      ? await open(src, start, seconds! + Math.max(0, -offset(h.props)) / RATE)
      : await load(src);
  h.sound = part ? all : all.subarray(Math.round(start * RATE) * 2);
  h.even = h.kind === "voice" ? evened(h.sound) : 1;
}
/** What brings a voice to the level every other voice is at, by 12 dB at most. Room tone and silence stay as they are. */
function evened(sound: Float32Array) {
  const sides = [0, 1].map((c) => {
      const side = new Float32Array(sound.length >> 1);
      for (let i = 0; i < side.length; i++) side[i] = sound[i * 2 + c];
      return side;
    }),
    is = loudness(sides);
  return is > -45 ? 10 ** (Math.min(12, Math.max(-12, -23 - is)) / 20) : 1;
}

/** Retire live controls in batches. The mixer retains the performing source, not its whole path. */
export function playingAfter(heard: Heard[], frame: number) {
  return heard.filter((h) => {
    const consumed = h.consumed ?? 0,
      count = frame + 1 - h.from - consumed;
    if (h.ended && count >= h.volume.length) return false;
    if (count >= 256 && count <= h.volume.length) {
      h.volume.splice(0, count);
      h.controls?.splice(0, count);
      h.consumed = consumed + count;
    }
    return true;
  });
}
/** Mixes frame after frame. A frame needs to know the next one's volumes and what has ended by then. */
export function mixer(fps: number, roles?: Uint8Array) {
  const each = RATE / fps,
    edge = RATE * 0.012,
    sources = new WeakMap<Heard, ReturnType<typeof excite>>(),
    listeners = new WeakMap<Heard, ReturnType<typeof perspective>>();
  let bed = 1;
  return (f: number, heard: Iterable<Heard>) => {
    const from = Math.round(f * each),
      n = Math.round((f + 1) * each) - from,
      talk = [new Float32Array(n), new Float32Array(n)],
      effects = [new Float32Array(n), new Float32Array(n)],
      under = [new Float32Array(n), new Float32Array(n)];
    for (const h of heard) {
      const { from: at, volume, sound, even = 1, kind, props, ended } = h;
      const consumed = h.consumed ?? 0,
        k = f - at - consumed,
        material = isFoley(props.src) ? props.src.foley : undefined;
      if ((!sound?.length && !material) || k < 0 || k >= volume.length) continue;
      const to = kind === "music" ? under : kind === "voice" ? talk : effects,
        delay = offset(props),
        first = from - (props.stretch?.at ?? Math.round(at * each) + delay),
        // Let an explicitly placed attack reach full gain, even on sample zero.
        rise = props.align
          ? Math.max(0, Math.min(edge, props.align.accent ?? 0, props.align.at))
          : material?.impact
            ? 0
            : edge,
        have = (sound?.length ?? 0) >> 1,
        v = volume[k],
        next = volume[k + 1] ?? v;
      const controls = h.controls?.[k],
        offsetInBlock = Math.max(0, -first),
        count = n - offsetInBlock;
      if (count <= 0) continue;
      let source = sources.get(h),
        listener = listeners.get(h);
      if (!source && material) {
        source = excite(material);
        sources.set(h, source);
        const skip = Math.round((props.start ?? 0) * RATE) + Math.max(0, first);
        if (skip > 0) {
          const advance = source(controls?.drive, skip);
          for (let i = 0; i < skip; i++) advance();
        }
      }
      if (!listener && controls?.space) {
        listener = perspective();
        listeners.set(h, listener);
      }
      const emit = source?.(controls?.drive, count),
        place = listener?.(controls?.space, count),
        end =
          ended && !props.stretch
            ? Math.round((at + consumed + volume.length) * each) - Math.round(at * each) - delay
            : Infinity,
        long = props.loop || material || place ? end : Math.min(have, end);
      for (let i = offsetInBlock; i < n && first + i < long; i++) {
        // from one frame's volume to the next, with a few milliseconds at each end so a cut never clicks
        const s = first + i,
          gain =
            (v + ((next - v) * i) / n) *
            even *
            Math.min(1, rise ? (s + Math.min(0, delay)) / rise : 1, (long - s) / edge),
          j = have && (s % have) * 2;
        let l = 0,
          r = 0;
        if (emit) l = r = emit();
        else if (sound && (props.loop || s < have)) {
          l = sound[j];
          r = sound[j + 1];
          if (place && !props.loop && have < end) {
            const release = Math.min(1, (have - s) / edge);
            l *= release;
            r *= release;
          }
        }
        if (place) {
          const positioned = place(l, r);
          l = positioned[0];
          r = positioned[1];
        }
        to[0][i] += l * gain;
        to[1][i] += r * gain;
        // Record what actually sounded in each 10 ms of a mastered film. A quiet
        // effect tail can otherwise be mistaken for room tone and played again.
        if (roles && gain && (l || r))
          roles[Math.floor((from + i) / (RATE / 100))] |= kind === "voice" ? 1 : 2;
      }
      // A film holds on to its cues for the full render. Free delay lines at the
      // end of each cue, even if its score is still reachable.
      if (ended && k === volume.length - 1) {
        if (source) sources.delete(h);
        if (listener) listeners.delete(h);
      }
    }
    // music goes 6 dB under anyone talking, quickly, and comes back slowly
    let power = 0;
    for (const c of talk) for (const x of c) power += x * x;
    const want = 10 * Math.log10(power / n / 2 + 1e-12) > -42 ? 10 ** (-6 / 20) : 1,
      was = bed;
    bed = want + (was - want) * Math.exp(-1 / fps / (want < was ? 0.08 : 0.45));
    talk.forEach((c, k) => {
      for (let i = 0; i < n; i++)
        c[i] += effects[k][i] + under[k][i] * (was + ((bed - was) * i) / n);
    });
    return talk;
  };
}
/** Joins blocks into one sound held under -1 dB, as they come. It keeps the last few milliseconds back to see peaks early. */
export function limiter() {
  let kept = [new Float32Array(0), new Float32Array(0)],
    state = { g: 1, before: [new Float32Array(TAPS), new Float32Array(TAPS)] };
  return (block: Float32Array[], last = false) => {
    const all = block.map((b, c) => {
        const o = new Float32Array(kept[c].length + b.length);
        o.set(kept[c]);
        o.set(b, kept[c].length);
        return o;
      }),
      hold = last ? 0 : Math.min(all[0].length, RATE * 0.005 + TAPS * 2);
    const out = held(all, 10 ** (-1.2 / 20), state, all[0].length - hold);
    kept = all.map((a) => a.slice(a.length - hold));
    return out;
  };
}
/** A film's whole sound, from what it's known to hear. */
export async function mix(
  heard: Heard[],
  fps: number,
  frames: number,
  lufs?: number,
  whole = false,
): Promise<Float32Array[]> {
  await Promise.all(
    heard.map((h) => {
      h.ended = true;
      return h.sound ? undefined : ready(h, whole ? undefined : h.volume.length / fps);
    }),
  );
  const out = [0, 1].map(() => new Float32Array(Math.round((frames * RATE) / fps))),
    roles =
      lufs !== undefined && heard.some((h) => h.kind === "voice")
        ? new Uint8Array(Math.ceil(out[0].length / (RATE / 100)))
        : undefined,
    frame = mixer(fps, roles),
    join = limiter();
  let at = 0;
  for (let f = 0; f < frames; f++) {
    const block = frame(
        f,
        heard.filter((h) => h.from <= f && h.from + h.volume.length > f),
      ),
      done = lufs === undefined ? join(block, f === frames - 1) : block;
    done.forEach((b, c) => out[c].set(b, at));
    at += done[0].length;
  }
  return lufs === undefined ? out : master(roles ? filled(out, roles) : out, lufs);
}

/** Room tone where a cut between two lines drops into dead silence: the quietest third of a second nearby, looped. */
function filled(sound: Float32Array[], roles: Uint8Array) {
  const hop = RATE / 100,
    n = Math.floor(sound[0].length / hop),
    level = Array.from({ length: n }, (_, k) => {
      let p = 0;
      for (const c of sound) for (let i = k * hop; i < (k + 1) * hop; i++) p += c[i] * c[i];
      return 10 * Math.log10(p / hop / 2 + 1e-12);
    });
  const voice = (a: number, b: number) => {
    for (let k = Math.max(0, a); k < b; k++) if (roles[k] === 1 && level[k] > -58) return true;
    return false;
  };
  for (let i = 1; i < n; i++) {
    if (level[i] > -88 || level[i - 1] <= -88) continue;
    let j = i;
    while (j < n && level[j] <= -88) j++;
    if (j - i < 5 || j - i > 300 || j === n || !voice(i - 3, i) || !voice(j, j + 3)) {
      i = j;
      continue;
    }
    let best = [Infinity, -1, 0];
    for (const tone of [30, 20, 12]) {
      for (let s = Math.max(0, i - 300); s < Math.min(n - tone, j + 300); s++) {
        const l = level.slice(s, s + tone);
        if (l.every((v, k) => roles[s + k] === 1 && v > -80 && v < -38)) {
          const sum = l.reduce((a, b) => a + b) / tone;
          if (sum < best[0]) best = [sum, s, tone];
        }
      }
      if (best[1] >= 0) break;
    }
    if (best[1] >= 0) {
      const src = best[1] * hop,
        len = best[2] * hop,
        turn = len - hop;
      for (const c of sound) {
        const room = c.slice(src, src + len);
        for (let k = 0, m = (j - i) * hop; k < m; k++) {
          const at = k % turn,
            w = k >= turn && at < hop ? at / hop : 1;
          c[i * hop + k] +=
            (room[at] * w + (w < 1 ? room[turn + at] * (1 - w) : 0)) *
            Math.min(1, k / hop, (m - k) / hop);
        }
      }
    }
    i = j;
  }
  return sound;
}

/** Integrated loudness, ITU-R BS.1770. */
export function loudness(channels: Float32Array[]) {
  const hop = RATE / 10,
    power = new Float64Array(Math.max(Math.floor(channels[0].length / hop), 1));
  // two filters, one after the other, written out: a video's sound goes through here many times
  for (const ch of channels)
    for (let k = 0, a = 0, b = 0, c = 0, d = 0; k < power.length; k++) {
      let sum = 0;
      for (let i = k * hop, to = Math.min(i + hop, ch.length); i < to; i++) {
        const x = ch[i],
          y = 1.53512485958697 * x + a,
          z = y + c;
        a = -2.69169618940638 * x + 1.69065929318241 * y + b;
        b = 1.19839281085285 * x - 0.73248077421585 * y;
        c = -2 * y + 1.99004745483398 * z + d;
        d = y - 0.99007225036621 * z;
        sum += (z * z) / hop;
      }
      power[k] += sum;
    }
  const blocks = Array.from(
    { length: Math.max(power.length - 3, 0) },
    (_, i) => (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4,
  );
  const level = (b: number[]) => -0.691 + 10 * Math.log10(b.reduce((a, c) => a + c, 0) / b.length),
    loud = blocks.filter((p) => -0.691 + 10 * Math.log10(p) > -70),
    gate = level(loud) - 10;
  return level(loud.filter((p) => -0.691 + 10 * Math.log10(p) > gate));
}
/** The waveform between the samples, where a peak can hide: a quarter, a half and three quarters of the way to the next. */
const TAPS = 12,
  between = [0.25, 0.5, 0.75].map((d) =>
    Float64Array.from({ length: TAPS * 2 }, (_, k) => {
      const x = k - TAPS + 1 - d;
      return (
        (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / (2 * TAPS + 1)) ** 2
      );
    }),
  );
/** Each sample's true peak in either channel, between it and its neighbours. Only loud places are looked at closely. */
function peaks(channels: Float32Array[]) {
  const n = channels[0].length,
    out = new Float32Array(n);
  for (const c of channels)
    for (let i = 0; i < n; i++) {
      const here = Math.abs(c[i]);
      out[i] = Math.max(out[i], here);
      if (i < TAPS || i >= n - TAPS || Math.max(here, Math.abs(c[i + 1])) < 0.4) continue;
      for (const taps of between) {
        let v = 0;
        for (let k = 0; k < TAPS * 2; k++) v += c[i + k - TAPS + 1] * taps[k];
        v = Math.abs(v);
        if (v > out[i]) out[i] = v;
        if (v > out[i + 1]) out[i + 1] = v;
      }
    }
  return out;
}
/** Louder by `gain`, its loud passages rounded 3 to 1 from 9 dB under the ceiling, so the limiter has little left to do. */
function rounded(channels: Float32Array[], gain: number, ceiling: number) {
  const n = channels[0].length,
    out = channels.map(() => new Float32Array(n)),
    floor = (ceiling * 10 ** (-9 / 20)) ** 2,
    up = 1 - Math.exp(-1 / (RATE * 0.01)),
    down = 1 - Math.exp(-1 / (RATE * 0.15));
  for (let i = 0, level = 0; i < n; i++) {
    const p = (channels[0][i] ** 2 + channels[1][i] ** 2) * gain * gain * 0.5;
    level += (p > level ? up : down) * (p - level);
    const g = level > floor ? gain * Math.cbrt(floor / level) : gain;
    out[0][i] = channels[0][i] * g;
    out[1][i] = channels[1][i] * g;
  }
  return out;
}
/** Held under a ceiling: down 5 ms before a peak, let go over 80. */
function held(
  channels: Float32Array[],
  ceiling: number,
  state = { g: 1, before: [new Float32Array(TAPS), new Float32Array(TAPS)] },
  count = channels[0].length,
) {
  const long = channels.map((c, k) => {
      const o = new Float32Array(TAPS + c.length);
      o.set(state.before[k]);
      o.set(c, TAPS);
      return o;
    }),
    tops = peaks(long).subarray(TAPS);
  const need = new Float32Array(tops.length),
    ahead = 1 / (RATE * 0.005),
    release = Math.exp(-1 / (RATE * 0.08));
  for (let i = tops.length - 1, next = 1; i >= 0; i--)
    need[i] = next = Math.min(1, ceiling / (tops[i] || 1e-9), next + ahead);
  const out = channels.map(() => new Float32Array(count));
  for (let i = 0; i < count; i++) {
    state.g = Math.min(need[i], 1 - (1 - state.g) * release);
    out.forEach((o, c) => (o[i] = channels[c][i] * state.g));
  }
  state.before = long.map((c) => c.slice(count, count + TAPS));
  return out;
}
/** Brought to `lufs` with no peak over -1 dB, in the samples or between them. Limiting takes loudness off, so it measures
 *  again and makes it up, to a tenth. */
export function master(channels: Float32Array[], lufs: number) {
  const is = loudness(channels);
  if (!Number.isFinite(is)) return channels;
  let gain = lufs - is,
    out = channels;
  const ceiling = 10 ** (-1.2 / 20);
  for (let i = 0, was: [number, number] | undefined; i < 8; i++) {
    out = held(rounded(channels, 10 ** (gain / 20), ceiling), ceiling);
    const now = loudness(out);
    if (Math.abs(lufs - now) < 0.1) break;
    const bought =
      was && Math.abs(gain - was[0]) > 0.01
        ? Math.min(1, Math.max(0.05, (now - was[1]) / (gain - was[0])))
        : 1;
    was = [gain, now];
    gain += (lufs - now) / bought;
  }
  return out;
}

export function wav([l, r]: Float32Array[], format: "pcm16" | "float32" = "pcm16"): Buffer {
  const n = l.length,
    size = format === "float32" ? 4 : 2,
    stride = r ? size * 2 : size,
    o = Buffer.alloc(44 + n * stride),
    s = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  o.write("RIFF", 0);
  o.writeUInt32LE(36 + n * stride, 4);
  o.write("WAVEfmt ", 8);
  o.writeUInt32LE(16, 16);
  o.writeUInt16LE(size === 4 ? 3 : 1, 20);
  o.writeUInt16LE(stride / size, 22);
  o.writeUInt32LE(RATE, 24);
  o.writeUInt32LE(RATE * stride, 28);
  o.writeUInt16LE(stride, 32);
  o.writeUInt16LE(size * 8, 34);
  o.write("data", 36);
  o.writeUInt32LE(n * stride, 40);
  for (let i = 0; i < n; i++) {
    const at = 44 + i * stride;
    if (size === 4) {
      o.writeFloatLE(l[i], at);
      if (r) o.writeFloatLE(r[i], at + 4);
    } else {
      o.writeInt16LE(s(l[i]), at);
      if (r) o.writeInt16LE(s(r[i]), at + 2);
    }
  }
  return o;
}
