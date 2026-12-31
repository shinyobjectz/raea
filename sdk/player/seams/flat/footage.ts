// Footage for the flat player: each clip has the picture that's on now, and the part of it that shows.
import type { Style, VideoProps } from "../../../scene";
import { type Clip as Read, current, living } from "../clips";
import type { Shot } from "./gpu";

export { info, openWhole, plan } from "../clips";
export type Clip = Read & {
  shot?: Shot;
  held?: readonly [number, number, number, number];
  show?: (rgb: unknown) => void;
};
export const clip = (props: VideoProps, box?: Style): Clip => ({ props, box, from: 0, parts: [] });
export const lit = (rgb: unknown) => rgb;
export async function advance(c: Clip) {
  const { shot, held } = await current(c);
  c.shot = (shot as Shot | undefined) ?? c.shot;
  c.held = held;
  living.set(c, () => {});
}
