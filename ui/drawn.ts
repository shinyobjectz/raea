// A film the page draws itself, with raea's own engine: a change is on the screen as soon as its code is here. It's asked and
// told what a video element is, so the player needn't know which of the two it has.
import type { Screen } from "../library/solid/player.tsx";
import { mount, type Site } from "../sdk/player/player.ts";

export type Drawn = Screen & {
  /** Takes a film in: from a moment of it, in seconds, or from where the last one was. */
  load: (site: Site, at?: number) => Promise<void>;
  end: () => void;
};
/** What one says of itself: another frame's there, it plays or it doesn't, or it can't go on. */
export type Says = { frame: () => void; plays: (is: boolean) => void; fails: () => void };

/** Seconds a film may take to be there, and the share of its frames that have to be shown: under it for three seconds on end,
 *  this computer or the way to it is too slow, and a video that's made elsewhere is better. */
const PATIENCE = 12,
  ENOUGH = 0.7;
let slow = false;
/** Whether a film is worth trying here. */
export const draws = () => !slow && "VideoDecoder" in globalThis;

export function drawn(into: HTMLElement, first: Site, says: Says): Drawn {
  let is = { frames: 1, fps: 30, width: 0, height: 0 },
    frame = 0,
    playing = false,
    quiet = false,
    over = false,
    loading = 0,
    was: { shown: number; due: number } | undefined,
    behind = 0;
  const late = () => {
      slow = true;
      if (!over) says.fails();
    },
    engine = mount(into, first, (what, more) => {
      if (what === "frame") {
        frame = more.frame;
        says.frame();
      }
      // one that's being taken in says so itself
      if (what === "wrong" && !loading && !over) says.fails();
      // it goes round, as a video here does
      if (what === "ended" && playing) void engine.play();
    }),
    watch = setInterval(async () => {
      // a page nobody's looking at isn't drawn, which is no fault of the computer's
      if (!playing || loading || document.hidden) return void (was = undefined);
      const { shown, due } = await engine.state();
      if (was && due - was.due > is.fps / 2)
        behind = shown - was.shown < (due - was.due) * ENOUGH ? behind + 1 : 0;
      was = { shown, due };
      if (behind > 2) late();
    }, 1000);
  return {
    get ratio() {
      return is.width / is.height;
    },
    get duration() {
      return is.frames / is.fps;
    },
    get currentTime() {
      return frame / is.fps;
    },
    set currentTime(s) {
      frame = Math.max(0, Math.min(is.frames - 1, Math.round(s * is.fps)));
      void engine.seek(frame).catch(() => {});
    },
    get paused() {
      return !playing;
    },
    get muted() {
      return quiet;
    },
    set muted(to) {
      quiet = to;
      void engine.ask("quiet", to);
    },
    async load(site, at) {
      loading++;
      let left = PATIENCE;
      const wait = setInterval(() => !document.hidden && !--left && late(), 1000);
      try {
        await engine.load(site);
        is = (await engine.state()) as any;
        if (at) await engine.seek(Math.min(is.frames - 1, Math.round(at * is.fps)));
      } finally {
        clearInterval(wait);
        loading--;
      }
    },
    async play() {
      playing = true;
      says.plays(true);
      await engine.play();
    },
    pause() {
      playing = false;
      says.plays(false);
      void engine.pause();
    },
    end() {
      over = true;
      clearInterval(watch);
      engine.remove();
    },
  };
}
