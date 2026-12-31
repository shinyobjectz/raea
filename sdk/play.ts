// A film or a game live in a window of its own, with its sound. It steps exactly as a render does, so a recording of what the
// player did renders to the same frames.
import sdl from "@kmamal/sdl";
import { writeFileSync } from "node:fs";
import { device, screen, video } from "./gpu";
import type { Film } from "./index";
import type { Event } from "./input";
import { md5, type Recording } from "./render";
import { world } from "./scene";
import { limiter, load, mix, mixer, RATE, ready } from "./sound";
import { prepare, rehearse, stage } from "./stage";

const OPENING = 3;
export type Options = {
  record?: string;
  played?: Recording;
  hidden?: boolean;
  prints?: string;
  sounds: string[];
  models: string[];
};
export async function play(
  film: Film,
  { record, played, hidden = false, prints, sounds, models }: Options,
) {
  const fps = film.fps ?? 30,
    frames = film.frames ?? played?.frames ?? Infinity,
    each = (f: number) => Math.round((f * RATE) / fps);
  await prepare(film, models);
  const known = film.frames ? await rehearse(film) : undefined,
    made = known?.heard.length ? await mix(known.heard, fps, frames, film.lufs) : undefined;
  if (!known) await Promise.all(sounds.map(load));
  const { target, step, draw, end } = await stage(film, known?.cuts, known?.depth),
    blind = !!prints; // a check of what is played needs no screen or speaker, so a server can run it
  const room = sdl.video.displays[0]?.usable ?? { width: 1280, height: 800 },
    fits = Math.min(1, (room.width * 0.9) / film.width, (room.height * 0.85) / film.height);
  const window = blind
      ? undefined
      : sdl.video.createWindow({
          title: "raea",
          width: Math.round(film.width * fits),
          height: Math.round(film.height * fits),
          resizable: true,
          webgpu: true,
          visible: !hidden,
        } as any),
    glass = window && screen(target, window);
  const speaker = blind
    ? undefined
    : sdl.audio.playback.openDevice(null, {
        channels: 2,
        frequency: RATE,
        format: "f32",
        buffered: 512,
      });

  const waiting: (f: number) => Event[] = (f) => {
    const now = live.splice(0).map(([, ...e]) => [f, ...e] as Event);
    kept.push(...now);
    return played ? played.events.filter((e) => e[0] === f) : now;
  };
  const live: Event[] = [],
    kept: Event[] = [];
  let way: ReturnType<typeof video> | undefined,
    open = true,
    drawn = 0,
    gaps = 0;
  speaker?.on("drain", (e) => {
    gaps += e.underruns;
  });
  const point = (what: "move" | "press" | "release") => (e: any) => {
    const { x, y, k } = glass!.fit(),
      big = window!.pixelWidth / window!.width;
    live.push([0, what, Math.round((e.x * big - x) / k), Math.round((e.y * big - y) / k)]);
  };
  window
    ?.on("mouseMove", point("move"))
    .on("mouseButtonDown", point("press"))
    .on("mouseButtonUp", point("release"));
  const named = (e: any) => (e.key === " " ? "space" : e.key.toLowerCase());
  window
    ?.on("keyDown", (e: any) => {
      if (!e.repeat && e.key) live.push([0, "down", named(e)]);
    })
    .on("keyUp", (e: any) => {
      if (e.key) live.push([0, "up", named(e)]);
    })
    // a window can be closed in the middle of a frame: it stays until the frame is done
    .on("beforeClose", (e) => {
      e.prevent();
      open = false;
    });

  const blend = mixer(fps),
    join = limiter(),
    heard: Float32Array[][] = [],
    seen: string[] = [];
  const say = (b: Float32Array[]) => {
    const n = b[0].length;
    if (!n) return;
    const o = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      o[i * 2] = b[0][i];
      o[i * 2 + 1] = b[1][i];
    }
    if (speaker) speaker.putData(Buffer.from(o.buffer));
    else heard.push(b);
  };
  const mixed = async (f: number, last = false) => {
    for (const h of world.heard) if (!h.sound) await ready(h);
    say(join(blend(f, world.heard), last));
    world.heard = world.heard.filter((h) => !h.ended || h.from + h.volume.length > f + 1);
  };
  let f = 0,
    began = performance.now();
  for (; open && f < frames; f++) {
    await step(f, waiting(f));
    if (made) say(made.map((c) => c.subarray(each(f), each(f + 1))));
    else if (f) await mixed(f - 1);
    // the picture keeps to the speaker's own clock: two frames of sound are always waiting
    if (f > OPENING && speaker) began -= (2000 / fps - speaker.queued / 8 / 48) * 0.05;
    const late = performance.now() - began - (f * 1000) / fps;
    // behind by more than a few frames, it lets the clock slip rather than rush
    if (late > 100) began += late;
    if (late < 1000 / fps || blind) {
      draw(f);
      if (glass) glass.show();
      else await (way ??= video(target, (p) => void seen.push(md5(p)))).frame();
      drawn++;
    }
    // the opening frames make the shaders; the clock and the speaker start once they are drawn
    if (f === OPENING) {
      await device.queue.onSubmittedWorkDone();
      began = performance.now() - (f * 1000) / fps;
      speaker?.play();
    }
    const wait = began + ((f + 1) * 1000) / fps - performance.now();
    await new Promise((d) => (wait > 1 && !blind ? setTimeout(d, wait - 1) : setImmediate(d)));
  }
  window?.destroy();
  for (const h of world.sounds) h.ended = true;
  if (!made && f) await mixed(f - 1, true);
  const took = (performance.now() - began) / 1000;
  await way?.done();
  if (record) writeFileSync(record, JSON.stringify({ frames: f, events: kept }));
  if (prints)
    writeFileSync(
      prints,
      JSON.stringify({
        frames: seen,
        sound: [0, 1].map((c) => {
          const o = new Float32Array(heard.reduce((n, b) => n + b[c].length, 0));
          let at = 0;
          for (const b of heard) {
            o.set(b[c], at);
            at += b[c].length;
          }
          return md5(new Uint8Array(o.buffer));
        }),
      }),
    );
  end();
  return `${f} frames, ${drawn} shown, in ${took.toFixed(1)} s, ${gaps} gaps in the sound`;
}
