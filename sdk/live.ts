// A video as it is now, for a page that's watching it. It's made in pieces while it plays, and whenever something in its
// space changes, again: only the pieces it shows in are made then. The page is told what the film is as well, and one that
// can draws it itself, in a frame that holds the film's code in; the pieces are for any that can't.
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { filmIn } from "./edit/project.ts";
import { basename, dirname } from "./path.ts";
import type { Bundle } from "./player/build.ts";
import type { Site } from "./player/player.ts";

const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
/** Frames from one on, up to another, and the name of what they show. */
export type Piece = { from: number; to: number; name: string };
/** Something a film is made of, by name, from one frame up to another. */
export type Bar = { lane: "picture" | "words" | "sound"; name: string; from: number; to: number };
/** What's told while a video is made: how it's put together, and then each piece and the sound as they're there. */
export type Told =
  | {
      film: {
        width: number;
        height: number;
        fps: number;
        pieces: Piece[];
        sound?: string;
        bars: Bar[];
      };
    }
  | { there: string };
/** What a page hears: that there's a film to have, by a number it has to itself (0 is none), how the video is put together, each piece as it's there, and how it ended. */
export type Heard = Told | { site: number } | { done: true } | { wrong: string } | { none: true };
type Live = {
  dir: string;
  of: string;
  /** what has been said since it was last begun, for a page that comes later */
  said: Heard[];
  pages: Set<(what: Heard) => void>;
  child?: ChildProcess;
  soon?: ReturnType<typeof setTimeout>;
  /** the film as it is now, for a page that draws it itself: too much to tell every one of them each time */
  site?: Uint8Array<ArrayBuffer>;
};

/** `site` makes what the page is given of a film, or nothing if it asks for files that aren't the page's to see. */
export function lives(
  halt: (child: ChildProcess) => void,
  site: (film: Bundle, files: [id: string, path: string][]) => Promise<Site | undefined>,
) {
  const all = new Map<string, Live>(),
    keyOf = (dir: string, of: string) => `${dir} ${of}`;
  let films = 0;
  const quit = (l: Live) => {
    clearTimeout(l.soon);
    l.soon = undefined;
    const { child } = l;
    l.child = undefined;
    if (child && child.exitCode === null) halt(child);
  };
  function begin(l: Live) {
    quit(l);
    l.said = [];
    l.site = undefined;
    const tell = (what: Heard) => {
        l.said.push(what);
        for (const page of l.pages) page(what);
      },
      scene = filmIn(l.dir)?.file;
    if (!scene) return tell({ none: true });
    const child = spawn(
      process.execPath,
      [CLI, "render", scene, "--live", ...(l.of ? [`--in=${l.of}`] : [])],
      {
        cwd: l.dir,
        env: { ...process.env, RAEA_PERSON: undefined },
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
      },
    );
    l.child = child;
    let wrong = "";
    child.stderr!.on("data", (d) => (wrong = `${wrong}${d}`.slice(-2000)));
    const lines = createInterface({ input: child.stdout! }).on("line", async (line) => {
      if (l.child !== child || !line.startsWith("{")) return;
      const what = JSON.parse(line);
      if (what.drawn === undefined) return tell(what);
      const is = what.drawn && (await site(what.drawn, what.files).catch(() => {}));
      if (l.child !== child) return;
      l.site = is ? Bun.gzipSync(JSON.stringify(is), { level: 1 }) : undefined;
      // where there's none for a page to draw, one that's drawing the last has to know
      tell({ site: is ? ++films : 0 });
    });
    child.on("close", (code) => {
      lines.close();
      if (l.child !== child) return;
      l.child = undefined;
      tell(code ? { wrong: wrong.trim().split("\n").at(-1) ?? "" } : { done: true });
    });
  }
  return {
    /** Has a page hear of a project's video, the one that has these factors, until it goes away. */
    watch(dir: string, of: string, page: (what: Heard) => void) {
      const key = keyOf(dir, of),
        l = all.get(key) ?? { dir, of, said: [], pages: new Set() };
      l.pages.add(page);
      if (all.get(key)) l.said.forEach(page);
      else {
        all.set(key, l);
        begin(l);
      }
      return () => {
        l.pages.delete(page);
        if (l.pages.size) return;
        all.delete(key);
        quit(l);
      };
    },
    /** The film that's being watched, as JSON that's been gzipped. */
    film: (dir: string, of: string) => all.get(keyOf(dir, of))?.site,
    /** Something in a space is another than it was. */
    changed(space: string) {
      for (const l of all.values())
        if (basename(dirname(l.dir)) === space) l.soon ??= setTimeout(() => begin(l), 60);
    },
    stop: () => all.forEach(quit),
  };
}
