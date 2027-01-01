// raea in a browser: the same scene, stepped the same way, a little ahead of a clock that's the sound's own. It runs in a
// frame with no way out but files.ts, and does what the page around it asks: load, play, pause, seek.
import { isFoley } from "../foley";
import type { Film } from "../index";
import type { Event } from "../input";
import { world } from "../scene";
import { limiter, load as hear, mixer, playingAfter, RATE, ready } from "../sound";
import { prepare, rehearse, stage } from "../stage";
import type { Bundle } from "./build";
import { samples } from "./seams/ffmpeg";
import { answers, bring, read, tell } from "./seams/files";
import { near, unplanned } from "./seams/clips";
import { back, chip, type Drawn, drawn, pixels, ring, room, show } from "./seams/gpu";
import { spent } from "./seams/paint";

/** Browsers read a model's pictures themselves; model.ts brings its own way for where there's none. */
const { createImageBitmap } = globalThis;
void import("../model").then(() => Object.assign(globalThis, { createImageBitmap }));

type Playing = {
  film: Film;
  bundle: Bundle;
  fps: number;
  frames: number;
  known?: Awaited<ReturnType<typeof rehearse>>;
  live: Awaited<ReturnType<typeof stage>>;
  /** the frame the scene is at */
  at: number;
  sound?: AudioBuffer;
  mixing?: boolean;
};
const speaker = new AudioContext({ sampleRate: RATE, latencyHint: "playback" }),
  loud = new GainNode(speaker);
loud.connect(speaker.destination);
let on: Playing | undefined,
  /** the next frame to draw, and those drawn and not yet shown */
  next = 0,
  waiting: Drawn[] = [],
  shown = -1,
  /** where it is, whatever happens to the film */
  place = 0,
  last: Drawn | undefined,
  /** what the page wants next: only the newest of its wishes is carried out */
  wish:
    | {
        at?: number;
        bundle?: Bundle;
        went: number;
        done: (v: unknown) => void;
        no: (e: unknown) => void;
      }
    | undefined,
  playing = false,
  rolling: { from: number; began: number } | undefined,
  voice: AudioBufferSourceNode | undefined,
  rung: (() => void) | undefined;
const ring_ = () => {
  rung?.();
  rung = undefined;
};
const counts = {
  drawn: 0,
  shown: 0,
  due: 0,
  late: 0,
  jumps: 0,
  step: 0,
  draw: 0,
  worst: 0,
  chip: 0,
  apart: 0,
};

/** What the speaker is playing at a moment, in its own seconds. Its clock comes in steps, so the computer's is used and
 *  kept to it; without a speaker the computer's is all there is. */
let drift: number | undefined;
function heard(now = performance.now()) {
  const { contextTime = 0, performanceTime = 0 } = speaker.getOutputTimestamp();
  if (speaker.state === "running" && contextTime) {
    const off = contextTime * 1000 - performanceTime;
    drift = drift === undefined || Math.abs(off - drift) > 80 ? off : drift + (off - drift) * 0.05;
  }
  return (now + (drift ?? 0)) / 1000;
}
/** The frame that's due. */
const due = (now?: number) =>
  on && rolling ? rolling.from + (heard(now) - rolling.began) * on.fps : next;

function hush() {
  voice?.stop();
  voice?.disconnect();
  voice = undefined;
}
/** Plays the sound from where the picture is. */
function speak() {
  hush();
  if (!on?.sound || !rolling) return;
  voice = new AudioBufferSourceNode(speaker, { buffer: on.sound });
  voice.connect(loud);
  const at = rolling.from / on.fps,
    // the speaker's time when that frame is due
    when = rolling.began,
    late = Math.max(0, speaker.currentTime + 0.01 - when);
  if (at + late < on.sound.duration) voice.start(when + late, at + late);
}

/** Moves the scene to a frame without drawing what's between. A film that keeps nothing from frame to frame goes straight
 *  there; one that does is run through every frame, from its start if need be, with nothing read or painted. */
async function go(p: Playing, to: number) {
  if (!p.bundle.keeps || to === p.at + 1 || to === p.at) {
    near(to, 1.5);
    await p.live.step(to);
    p.at = to;
    return;
  }
  if (to < p.at) {
    leave(p);
    p.live = await stage(p.film, undefined, p.known?.depth);
    p.at = -1;
  }
  while (p.at < to - 1) await p.live.skip(++p.at);
  near(to, 1.5);
  await p.live.step(++p.at);
}

/** Clears a scene away, with what it has on the graphics chip. */
function leave({ live }: Playing) {
  let scene: any = [...world.surfaces][0]?.mesh ?? [...world.models][0];
  while (scene?.parent) scene = scene.parent;
  for (const s of world.surfaces) s.texture?.dispose();
  scene?.traverse((o: any) => {
    o.geometry?.dispose();
    for (const m of [o.material ?? []].flat()) m.dispose();
  });
  live.end();
}

/** Takes a film's code in, in place of whatever was playing. */
async function take(bundle: Bundle) {
  const t: Record<string, number> = {};
  let was = performance.now();
  const lap = (k: string) => {
    t[k] = performance.now() - was;
    was = performance.now();
  };
  await bring(bundle.whole);
  lap("files");
  (globalThis as any).raea = {
    ...bundle.told,
    project: bundle.project && {
      ...bundle.project,
      named: (of: string) => {
        const n = bundle.project!.named[of];
        if (!n) throw new Error(`the player wasn't told what ${of} is`);
        return n;
      },
      gone: (of: string) => bundle.project!.gone[of] ?? `there's nothing to follow in ${of}`,
    },
  };
  const code = async () => {
      const url = URL.createObjectURL(new Blob([bundle.code], { type: "text/javascript" })),
        its = (await import(/* webpackIgnore: true */ url)) as { default: Film };
      URL.revokeObjectURL(url);
      return its.default;
    },
    film = await code();
  if (film.frames) film.dry = await code();
  lap("code");
  await prepare(film, bundle.models);
  lap("fonts");
  unplanned();
  if (on) leave(on);
  on = undefined;
  const known = film.frames ? await rehearse(film) : undefined;
  lap("rehearse");
  if (!known) await Promise.all(bundle.sounds.map(hear));
  const fps = film.fps ?? 30,
    // as many as a second of it, within what a graphics chip can spare
    deep = known
      ? Math.max(
          6,
          Math.min(fps, Math.floor((bundle.memory ?? 130e6) / (film.width * film.height * 4))),
        )
      : 3;
  ring(film.width, film.height, deep + 1);
  const live = await stage(film, undefined, known?.depth);
  lap("stage");
  return {
    made: { film, bundle, fps, frames: film.frames ?? Infinity, known, live, at: -1 } as Playing,
    t,
  };
}
let thread: Promise<Worker> | undefined,
  /** the end of the mix that's being made: one at a time, and only for the newest cut */
  made: Promise<unknown> = Promise.resolve();
/** The thread that mixes. It's kept, and what it has heard with it, so a changed cut only reads what's new. */
async function mixes() {
  const code = await read("player:mixing.js", 0),
    w = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  w.addEventListener("message", async ({ data: { file, how, id } }) => {
    if (!file) return;
    const sound = await samples(file, how).catch((e) => {
      wrong(e);
      return new Float32Array(2);
    });
    w.postMessage({ id, sound }, [sound.buffer]);
  });
  return w;
}
async function sounds(p: Playing) {
  await made;
  if (on !== p || !p.known?.heard.length) return;
  const t = performance.now(),
    heard = await Promise.all(
      p.known.heard.map(async ({ props, from, volume, kind, controls }) => {
        const { src, start, loop, stretch, align } = props;
        return {
          props: {
            src: typeof src === "string" || isFoley(src) ? src : { sound: await hear(src) },
            start,
            loop,
            align: align && { ...align },
            stretch: stretch && { ...stretch },
          },
          from,
          volume,
          controls,
          kind,
        };
      }),
    ),
    w = await (thread ??= mixes()),
    { sides, error } = await new Promise<{ sides?: Float32Array[]; error?: string }>((go) => {
      w.addEventListener("message", function done({ data }) {
        if (data.file) return;
        w.removeEventListener("message", done);
        go(data);
      });
      w.postMessage({ heard, fps: p.fps, frames: p.frames, lufs: p.film.lufs });
    });
  if (!sides) throw new Error(error);
  if (on !== p) return;
  const b = new AudioBuffer({ length: sides[0].length, numberOfChannels: 2, sampleRate: RATE });
  sides.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  p.sound = b;
  tell("sound", { took: performance.now() - t });
  if (rolling) speak();
}

/** What's drawn next, and when it's too late to draw it: it goes on from where the sound is by now. */
async function ahead() {
  for (;;) {
    if (wish) {
      const w = wish;
      wish = undefined;
      first?.done(undefined);
      first = undefined;
      place = w.at ?? place;
      let t: Record<string, number> = {};
      if (w.bundle)
        try {
          const taken = await take(w.bundle);
          on = taken.made;
          t = taken.t;
        } catch (e) {
          // one that's wrong from the start leaves the last one where it was
          w.no(e);
          wrong(e);
          continue;
        }
      hush();
      rolling = undefined;
      shown = -1;
      const to = Math.min(Math.max(0, Math.round(place)), (on?.frames ?? 1) - 1),
        have = w.bundle ? -1 : waiting.findIndex((d) => d.frame === to);
      if (have < 0) next = to;
      // one that's been drawn ahead is as good as there
      for (const d of waiting.splice(0, have < 0 ? Infinity : have)) back(d);
      first = { ...w, t };
      if (w.bundle && on) {
        const film = on;
        film.mixing = !!film.known?.heard.length;
        made = sounds(film)
          .catch(wrong)
          .finally(() => {
            film.mixing = false;
          });
      }
      continue;
    }
    if (!on || next >= on.frames || !room()) {
      await new Promise<void>((go) => (rung = go));
      continue;
    }
    if (rolling && on.known && next < due()) {
      counts.jumps++;
      next = Math.min(on.frames - 1, Math.ceil(due()) + 1);
    }
    const f = next,
      p = on,
      t = performance.now();
    if (p.known) await go(p, f);
    else await played(p, f);
    if (wish) continue;
    const u = performance.now();
    waiting.push(drawn(f, () => p.live.draw(f)));
    next = f + 1;
    counts.drawn++;
    counts.step += u - t;
    counts.draw += performance.now() - u;
    counts.worst = Math.max(counts.worst, performance.now() - t);
    // drawing gives way to showing
    await new Promise<void>((go) => {
      turn.port1.onmessage = () => go();
      turn.port2.postMessage(0);
    });
  }
}
const turn = new MessageChannel();
let first: (NonNullable<typeof wish> & { t: Record<string, number> }) | undefined;
const wrong = (e: any) => tell("wrong", { why: `${e?.message ?? e}`, stack: e?.stack });

// a game: its sound is mixed as it goes, with what the player does in it
const events: Event[] = [];
let blend = mixer(60),
  join = limiter(),
  spoken = 0;
async function played(p: Playing, f: number) {
  if (f === 0) {
    blend = mixer(p.fps);
    join = limiter();
    spoken = 0;
  }
  if (f !== p.at + 1) await go(p, f);
  else {
    near(f, 0);
    await p.live.step(
      f,
      events.splice(0).map(([, ...e]) => [f, ...e] as Event),
    );
    p.at = f;
  }
  for (const h of world.heard) if (!h.sound) await ready(h);
  const [l, r] = join(blend(f, world.heard));
  world.heard = playingAfter(world.heard, f);
  if (!l.length || !playing) return;
  const b = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: RATE });
  b.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
  b.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  const s = new AudioBufferSourceNode(speaker, { buffer: b });
  s.connect(loud);
  spoken = Math.max(spoken, speaker.currentTime + 0.02);
  s.start(spoken);
  spoken += b.duration;
}

/** How often the screen is ready, in milliseconds, and when it last was. */
let every = 1000 / 60,
  before = 0;
/** The chip is done with it. Safari's may never say so once there's nothing more to draw, so in time it's taken to be. */
const there = (d: Drawn) => d.took !== undefined || performance.now() - d.began > 100;
/** Shows the frame that's due, each time the screen is ready for one. */
function tick(now = performance.now()) {
  const gap = now - before;
  before = now;
  if (gap > 1) every = gap < every ? gap : every + (Math.min(gap, 50) - every) / 60;
  if (!on) return;
  // A first frame and seeks stay available while a film mixes. Muted playback
  // and games can advance immediately, even if a recording is still loading.
  const starting = playing && (!on.mixing || loud.gain.value === 0);
  if (!rolling && !starting && shown >= 0) return;
  if (!rolling && starting) {
    // it starts once there's something to go on with
    const enough = Math.min(on.known ? 4 : 1, on.frames - (waiting[0]?.frame ?? 0));
    if (waiting.length < enough && shown < 0) return;
    const from = on.sound && shown >= 0 ? shown : (waiting[0]?.frame ?? shown),
      began = heard(now);
    if (speaker.state === "running" && drift === undefined) return;
    // frames change halfway between two times the screen is ready, so one a little early or late finds the same frame
    rolling = { from, began: began - every / 2000 };
    if (on.sound) {
      // Give the device time to schedule the opening sample. Starting the clock
      // in the past would skip that attack as if playback had already begun.
      rolling.began = Math.max(rolling.began, speaker.currentTime + 0.01);
      speak();
    }
  }
  const f = rolling ? Math.floor(due(now)) : Infinity;
  if (rolling && f < rolling.from) return;
  while (waiting.length > 1 && waiting[1].frame <= f && there(waiting[1]) && rolling) {
    counts.late++;
    back(waiting.shift()!);
  }
  const d = waiting[0];
  if (d && there(d) && d.frame <= f) {
    counts.chip = Math.max(counts.chip, d.took ?? 100);
    waiting.shift();
    show(d);
    if (last) back(last);
    last = d;
    shown = place = d.frame;
    counts.shown++;
    if (first) {
      const { done, went, t } = first;
      first = undefined;
      done({ frame: shown, took: performance.now() - went, ...t });
    }
    tell("frame", { frame: shown });
  }
  if (rolling) {
    counts.due = Math.min(f, on.frames - 1) - rolling.from + 1;
    const { contextTime = 0, performanceTime = 0 } = speaker.getOutputTimestamp(),
      said = contextTime + (now - performanceTime) / 1000 - rolling.began;
    if (contextTime && f < on.frames)
      counts.apart = Math.max(
        counts.apart,
        Math.abs(said - (shown - rolling.from + 0.5) / on.fps) * 1000,
      );
    if (shown >= on.frames - 1) {
      stop();
      tell("ended");
    }
  }
  ring_();
}
function stop() {
  playing = false;
  rolling = undefined;
  hush();
}
const ask = (w: Pick<NonNullable<typeof wish>, "at" | "bundle">) =>
  new Promise((done, no) => {
    wish?.done(undefined);
    // a wish not yet begun keeps its film when a new place is asked for
    wish = { ...wish, ...w, went: performance.now(), done, no };
    ring_();
  });
answers({
  /** Takes a film in, from a frame of it or, over another, from where that one is. */
  load: (bundle: Bundle, at?: number) => ask({ bundle, at }),
  seek: (at: number) => ask({ at }),
  play: async () => {
    if (!on || playing) return;
    if (shown >= on.frames - 1) void ask({ at: 0 }).catch(() => {});
    // a browser may keep the speaker until somebody presses something; the picture goes on without it
    await Promise.race([speaker.resume(), new Promise((go) => setTimeout(go, 200))]);
    for (const k in counts) counts[k as keyof typeof counts] = 0;
    playing = true;
  },
  pause: () => {
    // what's been drawn ahead is still good
    stop();
    return shown;
  },
  quiet: (is: boolean) => {
    loud.gain.value = is ? 0 : 1;
  },
  state: () => ({
    frame: shown,
    playing,
    frames: on?.frames,
    fps: on?.fps,
    width: on?.film.width,
    height: on?.film.height,
    buffered: waiting.length,
    speaker: speaker.state,
    sound: on?.sound?.duration,
    mixing: !!on?.mixing,
    heap: (performance as any).memory?.usedJSHeapSize,
    ...counts,
    ...spent,
    on: chip,
  }),
  /** The picture that's shown, as it was drawn. */
  picture: async () => (last ? pixels(last) : undefined),
  heard: () => on?.sound && [0, 1].map((c) => on!.sound!.getChannelData(c).slice()),
});
const point = (what: "move" | "press" | "release") => (e: PointerEvent) => {
  const c = document.querySelector("canvas")!,
    r = c.getBoundingClientRect(),
    k = Math.min(r.width / c.width, r.height / c.height);
  events.push([
    0,
    what,
    Math.round((e.clientX - r.x - (r.width - c.width * k) / 2) / k),
    Math.round((e.clientY - r.y - (r.height - c.height * k) / 2) / k),
  ]);
};
addEventListener("pointermove", point("move"));
addEventListener("pointerdown", point("press"));
addEventListener("pointerup", point("release"));
const key = (e: KeyboardEvent) => (e.key === " " ? "space" : e.key.toLowerCase());
window.addEventListener("keydown", (e) => e.repeat || events.push([0, "down", key(e)]));
window.addEventListener("keyup", (e) => events.push([0, "up", key(e)]));
window.addEventListener("error", (e) => wrong(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => wrong(e.reason));

// the page says when the screen is ready: Safari tells a frame like this one only every other time, until somebody has
// clicked in it
answers({ screen: () => tick() });
const run = (): Promise<void> =>
  ahead().catch((e) => {
    // a film that fails is over; the next one starts afresh
    wrong(e);
    on = undefined;
    first?.no(e);
    first = undefined;
    return run();
  });
void run();
tell("here", { chip });
