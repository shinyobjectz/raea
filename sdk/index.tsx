// What a film is written with, beside Solid and Three.js themselves.
import { createContext, Show, useContext } from "solid-js";
import { cutFrames } from "./edit/timeline";

export {
  Captions,
  Cut,
  During,
  type Framing,
  type Line,
  type Now,
  useLoudness,
  when,
} from "./edit/timeline";
// Solid's own, so one import does
export { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
export { type Chip, onChip, onDraw, onFrame, onKey, useKey, usePointer } from "./input";
export { grade, lut, type Picture, type Shader } from "./shader";
export { type Music, music } from "./music";
/** A song's beats, once it has been heard: `const song = await beats(file)`, then <music src={file} start={song.start} />, and
 *  song.at and song.bars are in seconds of the film. song.energy is how full it is at each of song.at, 0 to 1, and song.parts
 *  is where it changes, as { from, to, energy }. */
export const beats = (
  file: string,
): Promise<{
  start: number;
  at: number[];
  bars: number[];
  energy: number[];
  parts: { from: number; to: number; energy: number }[];
}> => (globalThis as any).raea.beats(file);

export type Film = {
  width: number;
  height: number;
  fps?: number;
  /** how long it is, where no <Cut> says so */
  frames?: number;
  /** its 3D drawn by following its light. A number is how many ways light could have come are tried for each dot */
  rays?: boolean | number;
  fonts?: string[];
  lufs?: number /** what it's made in, as "1080x1080" */;
  sizes?: string[];
  view: () => unknown;
  /** itself again, from code of its own, to be gone through before it's drawn */
  dry?: Film;
};
/** A film as it's written: one font needs no brackets. */
type Written<F> = Omit<F, "fonts"> & { fonts?: string | string[] };
const listed = (fonts?: string | string[]) => (fonts ? [fonts].flat() : undefined);
const sized = () => {
  const size = useFactors().size;
  if (!size) return {};
  const m = size.match(/^(\d+)x(\d+)$/);
  if (!m) throw new Error(`a size is like 1080x1920, not ${size}`);
  return { width: +m[1], height: +m[2] };
};
/** What the video being made is: { opening: "price", size: "1080x1080" }, and what the job's brief.md says. */
export const useFactors = (): Record<string, string> => {
  const r = (globalThis as any).raea;
  return { ...r?.project?.factors, ...r?.factors };
};
/** One of its factors, with what a table gives that value: for offer=summer, `useFactor("offer")?.code` is what
 *  factors/offer.csv has under `code` beside `summer`. So a new line in the table is a new video, and the scene is as it was. */
export const useFactor = (name: string): Record<string, string> | undefined => {
  const value = useFactors()[name];
  return value === undefined
    ? undefined
    : { ...(globalThis as any).raea?.project?.given?.[name], value };
};
/** Who the video is for, by its factor `identity`: whatever their identity.md gives, as `useIdentity()?.logo`. Any other
 *  factor can name one too, so a cast is a matrix: with `who: [mara, joe]`, `useIdentity("who")` is whose turn it is. */
export const useIdentity = (factor = "identity"): Record<string, any> | undefined => {
  const p = (globalThis as any).raea?.project;
  return factor === "identity" ? p?.identity : p?.cast?.[factor];
};
/** A film: its size and what's in it. It's as long as the cut, and `tail` seconds more, unless it has `frames` of its own. A
 *  file's default export. */
export const film = ({ tail = 0, ...f }: Written<Film> & { tail?: number }): Film => ({
  lufs: -14,
  ...f,
  fonts: listed(f.fonts),
  ...sized(),
  frames: f.frames ?? cutFrames(f.fps ?? 30) + Math.round(tail * (f.fps ?? 30)),
});
/** A game: a film with no length, which goes on for as long as it's played. */
export const game = (g: Written<Omit<Film, "frames" | "lufs">>): Film => ({
  fps: 60,
  ...g,
  fonts: listed(g.fonts),
  ...sized(),
});

export const Clock = createContext<() => number>(() => 0);
/** The frame being drawn, counted from the start of the part it's read in. */
export const useFrame = () => useContext(Clock);

/** Something that's there from one frame for so many, with its own clock. */
export function Part(props: { from?: number; frames: number; children: any }) {
  const frame = useFrame(),
    local = () => frame() - (props.from ?? 0);
  return (
    <Show when={local() >= 0 && local() < props.frames}>
      <Clock value={local}>{props.children}</Clock>
    </Show>
  );
}

/** How far `x` is from `a` to `b`, 0 to 1. */
export const ramp = (x: number, a: number, b: number) =>
  Math.min(Math.max((x - a) / (b - a), 0), 1);
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** From 0 to 1 as `t` goes from 0 to 1, and still before and after. */
export const easeIn = (t: number) => clamp(t) ** 3;
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? easeIn(2 * t) : 1 + easeOut(2 * t - 1)) / 2;
/** 0 to 1 as a spring goes, `seconds` after it's let go. */
export function spring(seconds: number, { stiffness = 100, damping = 12, mass = 1 } = {}) {
  if (seconds <= 0) return 0;
  const w = Math.sqrt(stiffness / mass),
    z = damping / (2 * Math.sqrt(stiffness * mass));
  if (z >= 1) return 1 - Math.exp(-w * seconds) * (1 + w * seconds);
  const d = w * Math.sqrt(1 - z * z);
  return (
    1 - Math.exp(-z * w * seconds) * (Math.cos(d * seconds) + ((z * w) / d) * Math.sin(d * seconds))
  );
}
