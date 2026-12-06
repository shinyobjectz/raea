// A story's footage compiled (docs/story.md, "Footage"): the shot list a composition plays, each shot's frames in the cut
// and in its clip, the effects in each shot's own seconds, and the credits every clip is owed.
import type { AnyFootage, Clip, Effect, Light, Move } from "./model.ts";

export type FootageCut = {
  id: string;
  beat: string;
  clip: string;
  src: string;
  /** the shot's first frame in the cut, and its length in frames */
  at: number;
  frames: number;
  /** where it starts in its clip, seconds, and how long it runs */
  from: number;
  seconds: number;
  place: string;
  light: Light;
  move: Move;
  effects: Required<Pick<Effect<string>, "kind" | "on" | "from" | "until" | "cover">>[];
};

/** The cut, shot by shot, at the footage's frame rate: frames are whole, and each shot starts where the last ended. */
export function footageCut(ft: AnyFootage): FootageCut[] {
  const clips = ft.clips as Record<string, Clip<string>>;
  let at = 0;
  return ft.shots.map((s) => {
    const c = clips[s.clip];
    const frames = Math.round(s.seconds * ft.fps);
    const cut: FootageCut = {
      id: s.id, beat: s.beat, clip: s.clip, src: c.src, at, frames, from: s.from, seconds: s.seconds,
      place: c.place, light: c.light, move: c.move,
      effects: (s.effects ?? []).map((fx) => ({ kind: fx.kind, on: fx.on, from: fx.from ?? 0, until: fx.until ?? s.seconds, cover: fx.cover })),
    };
    at += frames;
    return cut;
  });
}

/** The cut's length in frames. */
export const footageFrames = (ft: AnyFootage) => footageCut(ft).reduce((n, s) => n + s.frames, 0);

/** One line per clip used, in the order first shown: who shot it, where, under what licence. */
export function credits(ft: AnyFootage): string[] {
  const clips = ft.clips as Record<string, Clip<string>>;
  return [...new Set(ft.shots.map((s) => s.clip))].map((k) => {
    const { source: s, place } = clips[k];
    return `${place}: ${s.by}, ${s.library} ${s.id} (${s.licence})${s.url ? ` ${s.url}` : ""}`;
  });
}
