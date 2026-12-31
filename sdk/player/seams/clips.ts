// The clips of a film, read ahead of the frames that show them by the browser's own decoder: only the part of each that's
// drawn, at the size it's drawn. Unlike FFmpeg's, a reader can go back.
import { type Clip as Native, type Part, shown } from "../../footage.ts";
import { pixels, world } from "../../scene";
import { give, type Shot, taken } from "./gpu";
import { opened } from "./media";

export type Clip = Pick<Native, "props" | "box" | "from" | "parts"> & { reader?: Reader };

export const info = async (src: string) => {
  const { video } = await opened(src);
  if (!video) throw new Error(`${src} has no picture`);
  if (!video.decodes) throw new Error(`this browser can't play ${src}`);
  return video as any;
};

const AHEAD = 8;
export type Planned = { from: number; frames: number; src: string; start: number } & Look;
/** The part of a file's picture that's drawn, the size it's drawn at, the size of the whole, and how its colours are
 *  written: one that doesn't say is taken as a render takes it. */
export type Look = { part: Part; size: [number, number]; of: [number, number]; colours: string };
const coloured = (i: { space?: string | null; width: number; height: number }) =>
  i.space ?? (Math.min(i.width, i.height) < 720 ? "smpte170m" : "bt709");
type Seen = { n: number; texture?: Shot };
export class Reader {
  used = true;
  #have: Seen[] = [];
  #last?: Seen;
  #run = 0;
  #next = 0;
  /** who waits for a frame, and the reading that waits for room */
  #wanted: (() => void)[] = [];
  #full?: () => void;
  #wrong?: Error;
  readonly of: Planned;
  constructor(of: Planned) {
    this.of = of;
  }
  #came() {
    for (const go of this.#wanted.splice(0)) go();
  }
  #room() {
    this.#full?.();
    this.#full = undefined;
  }
  /** Reads on from its frame `n`. */
  async read(n: number) {
    const run = ++this.#run,
      { src, start, frames } = this.of,
      { fps } = world;
    for (const s of this.#have.splice(0)) if (s.texture) give(s.texture);
    this.#next = n;
    this.#wrong = undefined;
    this.#room();
    try {
      const { sink } = (await opened(src)).video!;
      const times = (function* () {
        // the picture that's up at that moment; a file's clock can be out by a millisecond
        for (let k = n; k < frames; k++) yield start + k / fps + 0.001;
      })();
      for await (const s of sink.samplesAtTimestamps(times)) {
        if (run !== this.#run) {
          s?.close();
          return;
        }
        const texture = s ? await taken(s, this.of) : undefined;
        s?.close();
        if (run !== this.#run) {
          if (texture) give(texture);
          return;
        }
        this.#have.push({ n: this.#next++, texture });
        this.#came();
        while (this.#have.length >= AHEAD && run === this.#run)
          await new Promise<void>((go) => (this.#full = go));
        if (run !== this.#run) return;
      }
    } catch (e: any) {
      if (run !== this.#run) return;
      this.#wrong = e;
      this.#came();
    }
  }
  /** Has its start ready, before it's on. */
  warm() {
    if (!this.#run || (this.#have[0]?.n ?? this.#next) !== 0) void this.read(0);
  }
  /** Its frame `n`, or its last one if it has ended. Nothing, once it reads from somewhere else instead. */
  async at(n: number): Promise<Shot | undefined> {
    n = Math.min(n, this.of.frames - 1);
    if (this.#last?.n === n) return this.#last.texture;
    const first = this.#have[0]?.n ?? this.#next;
    if (n < first || n > this.#next + 24 || !this.#run) void this.read(n);
    const run = this.#run;
    while (run === this.#run) {
      while (this.#have[0]?.n < n) {
        const { texture } = this.#have.shift()!;
        if (texture) give(texture);
      }
      this.#room();
      const s = this.#have[0];
      if (s?.n === n) {
        if (this.#last?.texture) give(this.#last.texture);
        this.#last = this.#have.shift();
        return s.texture;
      }
      if (this.#wrong) throw this.#wrong;
      await new Promise<void>((go) => this.#wanted.push(go));
    }
  }
  stop() {
    this.used = false;
  }
  end() {
    this.#run++;
    this.#room();
    this.#came();
    for (const s of [...this.#have.splice(0), this.#last]) if (s?.texture) give(s.texture);
    this.#last = undefined;
  }
}

let planned: Planned[] = [];
const readers = new Map<string, Reader>();
const reader = (p: Planned) => {
  const key = JSON.stringify(p);
  return readers.get(key) ?? readers.set(key, new Reader(p)).get(key)!;
};
/** Each clip that's on, and what it leaves when it goes. */
export const living = new Map<Clip, () => void>();
const even = (n: number) => Math.round(n / 2) * 2;
const boxOf = (c: Pick<Clip, "props" | "box">): [number, number] =>
  c.props.size ??
  (!c.box ? [720, 720] : [pixels(c.box.width, world.W), pixels(c.box.height, world.H)]);
/** After the dry run: every clip, when it's on and what is drawn of it. */
export async function plan(clips: Clip[]) {
  planned = await Promise.all(
    clips.map(async (c) => {
      const i = await info(c.props.src),
        all = c.parts.map((held) =>
          shown({ ...c, props: { ...c.props, ...(held as any) } } as any, i),
        );
      const x = Math.min(...all.map((p) => p[0])),
        y = Math.min(...all.map((p) => p[1])),
        r = Math.max(...all.map((p) => p[0] + p[2])),
        b = Math.max(...all.map((p) => p[1] + p[3])),
        k = Math.min(1, boxOf(c)[0] / Math.min(...all.map((p) => p[2])));
      const part: Part = [
        even(x),
        even(y),
        Math.min(even(r - x), i.width - even(x)),
        Math.min(even(b - y), i.height - even(y)),
      ];
      return {
        from: c.from,
        frames: c.parts.length,
        src: c.props.src,
        start: c.props.start ?? 0,
        part,
        size: [even(part[2] * k), even(part[3] * k)] as [number, number],
        of: [i.width, i.height] as [number, number],
        colours: coloured(i),
      };
    }),
  );
  return planned as any;
}
/** Has every clip that's on within `seconds` reading, and lets go of what's neither near nor used. */
export function near(frame: number, seconds: number) {
  const soon = new Set<Reader>();
  for (const p of planned)
    if (p.from <= frame + world.fps * seconds && p.from + p.frames > frame) {
      const r = reader(p);
      soon.add(r);
      if (p.from > frame) r.warm();
    }
  for (const [c, gone] of living)
    if (!world.clips.has(c as any)) {
      living.delete(c);
      c.reader?.stop();
      gone();
    }
  for (const [key, r] of readers)
    if (!r.used && !soon.has(r)) {
      r.end();
      readers.delete(key);
    }
}
export const unplanned = () => {
  planned = [];
};
/** The reader of a clip that has come on, wherever in it the film is now. A game's clip was never planned: all of its
 *  picture is read, as large as it's shown. */
export async function openWhole(c: Clip): Promise<Reader> {
  const now = world.frame,
    on = planned.filter(
      (p) => p.src === c.props.src && p.from <= now && p.from + Math.max(p.frames, 1) > now,
    );
  let p = on.find((p) => p.start === (c.props.start ?? 0)) ?? on[0];
  if (!p) {
    const i = await info(c.props.src),
      [W, H] = boxOf(c),
      k = Math.min(1, Math.max(W / i.width, H / i.height) * (c.props.zoom ?? 1)),
      of: [number, number] = [i.width, i.height];
    p = {
      from: c.from,
      frames: Infinity,
      src: c.props.src,
      start: c.props.start ?? 0,
      part: [0, 0, ...of],
      size: [even(i.width * k), even(i.height * k)],
      of,
      colours: coloured(i),
    };
  }
  const r = reader(p);
  r.used = true;
  return r;
}

/** The frame of a clip that's on now, and the part of it that shows, as shares of what was read. */
export async function current(c: Clip) {
  const { part, of, from } = c.reader!.of,
    now = shown(c as any, { width: of[0], height: of[1] } as any);
  return {
    shot: await c.reader!.at(world.frame - from),
    held: [
      (now[0] - part[0]) / part[2],
      (now[1] - part[1]) / part[3],
      now[2] / part[2],
      now[3] / part[3],
    ] as const,
  };
}
