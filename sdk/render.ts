// A film to a file: rehearsed once for its cuts and sounds, then drawn frame by frame while FFmpeg writes. A game is drawn
// from a recording of someone playing it.
import { backend as backendFor, explain, type Problem } from "./rays/support";
import { encoder, ffmpeg, ffmpegPipe } from "./ffmpeg.ts";
import type { ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { chip, still, straight, video } from "./gpu";
import type { Film } from "./index";
import type { Event } from "./input";
import { writer as onChip } from "./frames";
import { unlike } from "./edit/so";
import { type Drawn, guess, late, slow, took } from "./slow";
import { layout } from "./layout";
import type { Piece, Told } from "./live";
import { lanes } from "./lanes";
import { joined, shelf, soundName } from "./pieces";
import { type Heard, world } from "./scene";
import { mix, wav } from "./sound";
import { alone, Footage, Lost, prepare, rehearse, stage } from "./stage";

export type Recording = { frames: number; events: Event[] };
export const md5 = (b: Uint8Array) => createHash("md5").update(b).digest("hex");

/** A scene run through with nothing drawn, for what's wrong with it. */
export async function tried(film: Film) {
  if (!film.frames)
    return [
      {
        level: "look",
        what: "it doesn't say how long it is, so nothing in it was tried: a film with no <Cut> has frames, as in film({ fps: 30, frames: 120 }); a game needs none",
      },
    ];
  if (film.width % 4 || film.height % 2)
    return [{ level: "broken", code: "film.size", what: wrongSize(film.width, film.height) }];
  await prepare(film, (globalThis as any).raea?.models ?? []);
  const { project, scene, factors } = (globalThis as any).raea ?? {},
    problems = new Map<string, Problem & { frame: number }>(),
    has: string[] = project?.has ?? [],
    { frame, found, written } = layout(project?.files, has.length > 0, film.frames - 1);
  let stopped: { level: string; what: string }[] = [];
  try {
    await rehearse(film, frame, (f, p) => {
      const key = JSON.stringify(p);
      if (!problems.has(key)) problems.set(key, { ...p, frame: f });
    });
  } catch (e: any) {
    stopped =
      e instanceof Lost
        ? e.message.split("\n").map((what) => ({ level: "broken", what }))
        : [{ level: "broken", what: `the scene stopped: ${(globalThis as any).raea.placed(e)}` }];
  }
  const { fps = 30 } = film;
  const way = problems.size ? (await import("./rays/chip")).chip() : undefined;
  const backend = backendFor(way ?? "");
  const diagnostics = [...problems.values()].map((p) => ({
    level: "broken",
    code: "rays.unsupported",
    scene,
    ...p,
    at: Math.round((p.frame * 48000) / fps),
    backend,
    device: typeof way === "string" ? chip : way?.name,
    fallback: typeof way === "string" ? way : undefined,
    factors: project?.factors ?? factors ?? {},
    what: `${scene} frame ${p.frame} (${backend}): ${explain(p)}`,
  }));
  if (stopped.length) return [...diagnostics, ...stopped];
  return [
    ...diagnostics,
    ...unlike(has, film, written),
    ...found(),
    ...world.ties.flatMap((t) =>
      t.shown.length > 1
        ? [
            {
              level: "look",
              at: (t.shown[1].from * 48000) / fps,
              what: `what follows ${t.of} shows ${t.shown.length} times: ${t.shown.map((s) => `"${s.text}"`).join(", ")}`,
            },
          ]
        : [],
    ),
  ];
}
/** What a file is called until it's whole. Two renders may be making the same one. */
const unfinished = (file: string) => `${file}.${randomUUID()}.part`;
/** Comes back when FFmpeg has written all there was. */
const done = (file: ChildProcess) =>
  once(file, "close").then(([code]) => {
    if (code) throw new Error("the video could not be written");
  });
/** Its parts are whole each by itself, as a page plays it while it's still coming. */
const PARTS = "+empty_moov+default_base_moof+frag_keyframe";
/** A video being written, a frame's planes at a time. */
function piped(to: string, W: number, H: number, fps: number) {
  const colours = "-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv".split(
      " ",
    ),
    file = ffmpegPipe(
      [
        ..."-v error -y".split(" "),
        // said before the frames come, or FFmpeg takes each to RGB and back to be sure
        ...colours,
        ...`-f rawvideo -pix_fmt nv12 -s ${W}x${H} -r ${fps} -i pipe:0`.split(" "),
        ...encoder(),
        // each begins with a picture that's whole and has none that wait for a later one, so any can follow any
        ..."-bf 0 -b:v 20M -maxrate 30M -bufsize 40M".split(" "),
        ...colours,
        ...`-movflags ${PARTS} -f mp4`.split(" "),
        to,
      ],
      ["pipe", "inherit", "inherit"],
    ),
    // it may stop before the end, and then nothing would ever take the next frame
    closed = done(file);
  closed.catch(() => {});
  file.stdin!.on("error", () => {});
  return {
    async write(planes: Buffer) {
      if (!file.stdin!.write(planes)) await Promise.race([once(file.stdin!, "drain"), closed]);
    },
    async end() {
      file.stdin!.end();
      await closed;
    },
  };
}
export type How = {
  /** the moments a picture is of */
  at: { frame?: number; seconds?: number }[];
  played?: Recording;
  prints?: string;
  models?: string[];
  /** the film's own */
  file?: string;
  /** where its pieces are kept */
  pieces: string;
  /** whether they're still there after a render that's stopped */
  kept?: boolean;
  /** drawn without having been rehearsed; found out when it isn't said */
  alone?: boolean;
  /** only the pieces, for a page that plays them */
  tell?: (what: Told) => void;
};

const wrongSize = (W: number, H: number) =>
  `a video can't be ${W}x${H}: its width has to be a multiple of 4, and its height of 2`;
export async function write(film: Film, out: string, how: How): Promise<string> {
  // most stills are of films with no footage, and those needn't be gone through once before
  if (how.alone === undefined && out.endsWith(".png") && film.frames) {
    await prepare(film, how.models ?? []);
    try {
      return await write(film, out, { ...how, alone: alone(film) });
    } catch (e) {
      if (!(e instanceof Footage)) throw e;
      return write(film, out, { ...how, alone: false });
    }
  }
  const { width: W, height: H, fps = 30 } = film,
    { played, prints, tell } = how,
    direct = !prints && straight(film),
    frames = film.frames ?? played?.frames,
    t0 = performance.now(),
    drawing: Drawn = { film: how.file ?? "", chip, rays: film.rays },
    seconds = () => `${((performance.now() - t0) / 1000).toFixed(1)} s`;
  if (W % 4 || H % 2) throw new Error(wrongSize(W, H));
  if (!frames)
    throw new Error(
      "it doesn't say how long it is: a film with no <Cut> has frames, as in film({ fps: 30, frames: 120 }), and a game is played with --record, then rendered with --input",
    );
  await prepare(film, how.models ?? []);
  const rays = film.rays ? (await import("./rays/chip")).chip : undefined;
  const made = tell && lanes(),
    known =
      film.frames && !how.alone
        ? await rehearse(film, made && (async () => made.see()), (f, p) => {
            throw new Error(
              `${how.file ?? "scene"} frame ${f} (${backendFor(rays!())}): ${explain(p)}`,
            );
          })
        : undefined,
    events = (f: number) => played?.events.filter((e) => e[0] === f);
  if (out.endsWith(".png")) {
    const all = [
        ...new Set(
          how.at.map((a) => Math.min(a.frame ?? Math.round((a.seconds ?? 0) * fps), frames - 1)),
        ),
      ].sort((a, b) => a - b),
      { target, skip, step, draw, by, heavy } = await stage(
        film,
        known?.cuts,
        known?.depth,
        all.map((from) => ({ from, to: from + 1 })),
        how.alone,
      ),
      pictures: Buffer[] = [];
    let f = 0,
      each = Infinity;
    for (const at of all) {
      // what a game shows comes of every frame before
      for (; f < at; f++) film.frames ? await skip(f) : await step(f, events(f));
      // the first also makes the shaders, so one that seems slow is drawn again to know
      for (let go = 0; go < (film.frames && all.length === 1 ? 2 : 1); go++) {
        const began = performance.now();
        await step(at, events(at));
        draw(at);
        const picture = await still(target);
        if (!go) pictures.push(picture);
        each = Math.min(each, performance.now() - began);
        if (each > 5000) break;
      }
      f++;
    }
    // several are a sheet no wider than what looks at it can see well
    const across = Math.min(all.length, W > H ? 3 : 5),
      sheet = `scale=${Math.min(W, 2 * Math.floor(1000 / across))}:-2,tile=${across}x${Math.ceil(all.length / across)}:padding=8:color=gray`;
    await ffmpeg(
      [
        ..."-f rawvideo -pix_fmt rgba -r 1 -s".split(" "),
        `${W}x${H}`,
        ..."-i pipe:0".split(" "),
        ...(all.length > 1 ? ["-vf", sheet, "-frames:v", "1"] : []),
        out,
      ],
      Buffer.concat(pictures),
    );
    const on = `on ${chip}${by ? `, its light followed by ${by}` : ""}${heavy()
        .map((what) => `\nlook    ${what}`)
        .join("")}`,
      among = guess(drawing, each),
      costs = slow(among ?? each, film, frames, !!among),
      more = costs && `\nlook    ${costs}`,
      time = (n: number) => `${(n / fps).toFixed(2)} s`;
    if (how.file) took(drawing, { alone: each });
    return all.length > 1
      ? `${all.length} moments, row by row: ${all.map(time).join(", ")}, ${on}${more}`
      : `frame ${all[0]}, at ${time(all[0])}, ${on}${more}`;
  }

  const kept = shelf(how.pieces),
    // a game is another each time it's played
    all: Piece[] = known?.pieces ?? [{ from: 0, to: frames, name: `${randomUUID()}.mp4` }],
    /** The sound as the video has it, kept as its pieces are. */
    encode = async (name: string, heard: Heard[]) => {
      if (kept.has(name) && !prints) return;
      const mixed = await mix(heard, fps, frames, film.lufs, !known),
        part = unfinished(kept.at(name)),
        // its beginning is written last, for it to say how much of what comes first is the codec's own
        args =
          "-f wav -i pipe:0 -c:a aac -b:a 256k -movflags +delay_moov+default_base_moof -frag_duration 2000000 -f mp4";
      await ffmpeg([...args.split(" "), part], wav(mixed));
      renameSync(part, kept.at(name));
      return mixed.map((c) => md5(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)));
    };
  let name = known?.heard.length ? soundName(film, known.heard) : undefined;
  tell?.({ film: { width: W, height: H, fps, pieces: all, sound: name, bars: await made!.all() } });
  let sound = name ? encode(name, known!.heard) : undefined;
  sound?.then(() => tell?.({ there: name! })).catch(() => {});
  // the same picture for a while is one piece, however often it comes
  const todo = all.filter(
      (p, i) => prints || (!kept.has(p.name) && all.findIndex((q) => q.name === p.name) === i),
    ),
    seen: string[][] = [],
    cost = { step: 0, draw: 0, out: 0 },
    /** what's worth knowing about how it was drawn */
    notes = new Set<string>();
  if (tell) for (const p of all) if (!todo.some((q) => q.name === p.name)) tell({ there: p.name });
  const make = async (todo: Piece[]) => {
    const { target, skip, step, draw, end, heavy } = await stage(
        film,
        known?.cuts,
        known?.depth,
        todo,
      ),
      picture = target.getContext().getCurrentTexture,
      ends: Promise<void>[] = [],
      /** What writes a piece. It has its name once it's whole. */
      opened = (p: Piece) => {
        const part = unfinished(kept.at(p.name));
        if (direct) {
          const w = onChip(part, W, H, fps, `movflags=${PARTS}`);
          return { part, frame: () => w.frame(picture()), end: w.end };
        }
        const w = piped(part, W, H, fps),
          its: string[] = [],
          way = video(target, (planes) => {
            if (prints) its.push(md5(planes));
            return w.write(planes);
          });
        seen.push(its);
        return { part, frame: way.frame, end: () => way.done().then(w.end) };
      };
    let last = performance.now(),
      f = 0,
      n = 0,
      second = 0,
      slower: ReturnType<typeof late> | undefined;
    const whole = todo.reduce((sum, p) => sum + p.to - p.from, 0),
      lap = (k: keyof typeof cost) => {
        const now = performance.now();
        cost[k] += now - last;
        last = now;
      };
    for (const p of todo) {
      const w = opened(p);
      for (; f < p.from; f++) await skip(f);
      for (; f < p.to; f++) {
        await step(f, events(f));
        lap("step");
        draw(f);
        lap("draw");
        await w.frame();
        lap("out");
        // the first makes the shaders: the two after it say what the rest will take
        if (++n === 1) second = last;
        if (tell || n < 3 || (slower && n < 12)) continue;
        const each = (last - second) / (n - 1),
          costs = slower ? slower(each, whole - n) : slow(each, film, whole, true);
        // it's often stopped by what ran it, and then started over in parts by who doesn't know it needn't be
        if (costs)
          console.error(
            slower || !film.frames || !how.kept
              ? costs
              : `${costs}. If it's stopped, the same command goes on from there`,
          );
        slower ??= late(each);
      }
      const ended = w.end().then(() => {
        renameSync(w.part, kept.at(p.name));
        tell?.({ there: p.name });
      });
      ended.catch(() => {});
      ends.push(ended);
    }
    await Promise.all(ends);
    // a few frames say little of all the others
    if (how.file && n > 20) took(drawing, { each: (last - second) / (n - 1) });
    for (const what of heavy()) notes.add(`\nlook    ${what}`);
    if (known) end();
  };
  let drawn = 0;
  for (let left = todo; left.length; ) {
    // what another is making is waited for, once there's nothing else to do
    const mine = prints ? left : left.filter((p) => !kept.has(p.name) && kept.mine(p.name));
    if (mine.length) {
      await make(mine);
      drawn += mine.reduce((sum, p) => sum + p.to - p.from, 0);
    } else await new Promise((r) => setTimeout(r, 50));
    left = left.filter((p) => !mine.includes(p) && !kept.has(p.name));
  }
  if (!known && world.heard.length) sound = encode((name = `${randomUUID()}.m4a`), world.heard);
  const heard = await sound;
  if (prints) writeFileSync(prints, JSON.stringify({ frames: seen.flat(), sound: heard }));
  if (!tell) {
    const file = ffmpegPipe(
        [
          ..."-v error -y -f mp4 -i pipe:0".split(" "),
          ...(name ? ["-i", kept.at(name)] : []),
          ..."-c copy -movflags +faststart".split(" "),
          out,
        ],
        ["pipe", "inherit", "inherit"],
      ),
      pieces = all.map((p) => kept.at(p.name));
    await Promise.all([
      pipeline(Readable.from(joined(pieces, fps), { objectMode: false }), file.stdin!),
      done(file),
    ]);
  }
  if (!known) for (const f of [all[0].name, name]) if (f) rmSync(kept.at(f), { force: true });
  kept.tidy();
  return `${frames} frames in ${seconds()} on ${chip} (${drawn} drawn${direct ? " in place" : ""}: ${Object.entries(
    cost,
  )
    .map(([k, v]) => `${k} ${(v / Math.max(drawn, 1)).toFixed(1)} ms`)
    .join(", ")})${[...notes].join("")}`;
}
