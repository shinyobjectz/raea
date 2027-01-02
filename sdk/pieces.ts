// A film is made in pieces of two seconds or less, each kept under the name of exactly what's seen in it. So a change makes
// only the pieces it shows in, a page can play them as they're made, and a whole video is all of them, one after another.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { isFoley } from "./foley";
import type { Info, Planned } from "./footage";
import type { Film } from "./index";
import type { Piece } from "./live";
import { join } from "./path.ts";
import { type El, type Heard, sharp, world } from "./scene";
import { told } from "./told";

/** One frame, before it's known what of each clip is read: its pages in words, and which frame of which clips it has. */
type Look = {
  pages: string;
  clips: [clip: number, frame: number][];
  plain: boolean;
};

const hash = (...of: unknown[]) =>
  createHash("md5")
    .update(of.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n"))
    .digest("hex");
const files = new Map<string, string>();
/** A file as it is now, without reading it. */
const stamp = (path: string) => {
  const had = files.get(path);
  if (had) return had;
  const s = existsSync(path) ? statSync(path) : undefined,
    is = `${path} ${s?.size} ${s?.mtimeMs}`;
  files.set(path, is);
  return is;
};

/** What there is of an element to paint. */
const painted = ({ el, text, props, children }: El): unknown => [
  el,
  text,
  Object.entries(props).filter(([, v]) => typeof v !== "function"),
  typeof props.src === "string" && stamp(props.src),
  children.map(painted),
];
const said = new WeakMap<object, string>();
/** What the frame that's been run shows. It isn't plain where there's more in it than pages, footage and shaders that can be
 *  told: what something in 3D looks like can't be without drawing it. */
export async function look(scene: any): Promise<Look> {
  const { frame, fps } = world,
    shaded = [...world.effects, ...[...world.clips].filter((c) => c.props.shader)],
    shades = await Promise.all(shaded.map((s) => told(s, frame, fps)));
  const written: any[] = scene.userData.kids ?? [],
    media: string[] = (globalThis as any).raea?.media ?? [];
  const pages = [...world.surfaces].map((s) => {
    sharp(s);
    // what's wholly see-through is there and not seen
    if (Number(s.el.props.style?.opacity ?? 1) <= 0) return 0;
    if (s.stale || !said.has(s)) {
      const { width, height, borderRadius } = s.el.props.style ?? {},
        is = JSON.stringify(s.clip ? [width, height, borderRadius] : painted(s.el));
      said.set(s, hash(is, media.filter((m) => is.includes(m)).map(stamp)));
      s.stale = false;
    }
    const { opacity, scale, rotate, translate } = s.el.props.style ?? {};
    return [
      written.indexOf(s.el),
      said.get(s),
      s.scale,
      s.el.props.depth,
      opacity,
      scale,
      rotate,
      translate,
    ];
  });
  return {
    pages: hash(pages, shades),
    clips: [...world.clips].map((c) => [world.filmed.indexOf(c), world.frame - c.from]),
    plain:
      shades.every(Boolean) &&
      written.every((n) => n.el || !n.isObject3D) &&
      [...world.clips].every((c) => c.box),
  };
}

/** Which of a file's own frames is up at a moment. */
const frameAt = ({ times }: Info, seconds: number) => {
  let a = 0,
    b = times.length;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    times[m] <= seconds ? (a = m) : (b = m);
  }
  return a;
};
/** What everything in a film rests on: raea itself, and its size. */
const base = ({ width, height, fps = 30, fonts = [] }: Film) =>
  hash((globalThis as any).raea?.made ?? "", width, height, fps, fonts.map(stamp));
/** Inputs a scene can read without importing a file, including a selected table row. */
function variant() {
  const { project, factors } = (globalThis as any).raea ?? {};
  return [{ ...project?.factors, ...factors }, project?.given, project?.identity, project?.cast];
}
/** The name of a film's sound, by what's heard when. Music is code, so it's as the code is. */
export const soundName = (film: Film, heard: Heard[]) =>
  `${hash(
    base(film),
    film.frames,
    film.lufs ?? "",
    heard.map(({ props: { src, start, loop, stretch, align }, from, volume, kind, controls }) => [
      typeof src === "string"
        ? stamp(src)
        : isFoley(src)
          ? src
          : [(globalThis as any).raea?.code, variant()],
      [start, loop, stretch, from, volume, kind, align, controls],
    ]),
  )}.m4a`;
/** Where the pieces are: a new one wherever footage comes in or goes, so what moves in time as a whole keeps its pieces. */
export function pieces(
  film: Film,
  looks: Look[],
  clips: Planned[],
  depth: boolean,
  /** what writes them: two that aren't written alike can't be in one video */
  straight: boolean,
): Piece[] {
  const { fps = 30 } = film,
    { code, project } = (globalThis as any).raea ?? {},
    all = hash(base(film), depth, straight),
    // Anything drawn in 3D can depend on a selected value or on a column of its row.
    // A standalone film has factors too, even though it has no project.
    whole = hash(code ?? "", project?.cut ?? "", variant(), film.rays, film.frames);
  const names = looks.map((l) =>
      hash(
        l.pages,
        l.clips.map(([n, k]) => {
          const c = clips[n];
          return [
            stamp(c.src),
            frameAt(c.info, c.start + 0.001 + k / fps),
            c.part,
            c.size,
            c.shown[k],
          ];
        }),
      ),
    ),
    out: Piece[] = [];
  for (let from = 0, to = 1; from < looks.length; from = to++) {
    while (
      to < looks.length &&
      to - from < fps * 2 &&
      !looks[to].clips.some(([, k]) => k === 0) &&
      looks[to].clips.length === looks[from].clips.length
    )
      to++;
    const plain = looks.slice(from, to).every((l) => l.plain);
    out.push({
      from,
      to,
      name: `${hash(all, plain ? "" : [whole, from], ...names.slice(from, to))}.mp4`,
    });
  }
  return out;
}

/** Pieces, one after another, as one file that's still coming: each is told when it begins, and only the first has a
 *  beginning of its own. FFmpeg would look into each picture by picture before it joined them. */
export function* joined(files: string[], fps: number) {
  let frames = 0,
    how: Buffer | undefined;
  for (const file of files) {
    const b = readFileSync(file),
      before = frames,
      at = b.indexOf("avcC"),
      its = b.subarray(at, at - 4 + b.readUInt32BE(at - 4));
    // the video says once how all of it is to be read. The odd one is made again next time
    if (!its.equals((how ??= its))) {
      rmSync(file);
      throw new Error("a part of the video wasn't written as the others are: render it again");
    }
    let scale = 0,
      begin = 0;
    const boxes = (from: number, to: number) => {
      for (let at = from; at < to; at += b.readUInt32BE(at)) {
        const kind = b.toString("latin1", at + 4, at + 8);
        if (kind === "moof") begin ||= at;
        if (/moov|trak|mdia|moof|traf/.test(kind)) boxes(at + 8, at + b.readUInt32BE(at));
        // how many parts its seconds have, how many frames there are, and when they begin
        if (kind === "mdhd") scale = b.readUInt32BE(at + (b[at + 8] ? 28 : 20));
        if (kind === "trun") frames += b.readUInt32BE(at + 12);
        if (kind === "tfdt")
          b.writeBigUInt64BE(
            b.readBigUInt64BE(at + 12) + BigInt(Math.round((before * scale) / fps)),
            at + 12,
          );
        // where its parts are, which isn't so any more
        if (kind === "mfra") b.write("free", at + 4);
      }
    };
    boxes(0, b.length);
    yield before ? b.subarray(begin) : b;
  }
}

/** The most that's kept of one space's pieces: over an hour of film. */
const ROOM = 4e9;
/** Where pieces are kept. Those that were used least lately make room. */
export function shelf(dir: string) {
  mkdirSync(dir, { recursive: true });
  const at = (name: string) => join(dir, name),
    making = new Set<string>();
  let saying: ReturnType<typeof setInterval> | undefined;
  return {
    at,
    /** Whether a piece is this render's to make. Of those started together for a film's videos, one makes what several have,
     *  and says so while it does; one that hasn't for a while has stopped. */
    mine(name: string) {
      if (!process.env.RAEA_TOGETHER) return true;
      const by = `${at(name)}.${process.env.RAEA_TOGETHER}`;
      try {
        writeFileSync(by, "", { flag: "wx" });
      } catch {
        const s = statSync(by, { throwIfNoEntry: false });
        if (s && Date.now() - s.mtimeMs < 10e3) return false;
        writeFileSync(by, "");
      }
      making.add(by);
      saying ??= setInterval(() => {
        for (const f of making) if (existsSync(f)) utimesSync(f, new Date(), new Date());
      }, 1000);
      return true;
    },
    has(name: string) {
      if (!existsSync(at(name))) return false;
      const now = new Date();
      utimesSync(at(name), now, now);
      return true;
    },
    tidy() {
      clearInterval(saying);
      for (const f of making) rmSync(f, { force: true });
      let left = ROOM;
      for (const f of readdirSync(dir)
        // another render's own notes come and go meanwhile
        .flatMap((name) => {
          const s = statSync(at(name), { throwIfNoEntry: false });
          return s ? { name, size: s.size, mtimeMs: s.mtimeMs } : [];
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs))
        if ((left -= f.size) < 0) rmSync(at(f.name), { force: true });
    },
  };
}
