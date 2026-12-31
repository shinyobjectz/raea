import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { ICONS, type IconName } from "../core/icons.ts";
import "../css/base.css";

type Own = {
  name?: IconName;
  /** one of your own: a path in a 24 by 24 square */
  path?: string;
};
export type IconProps = Own & Omit<JSX.IntrinsicElements["svg"], keyof Own>;
/** A small picture that goes by a name. What it stands for is said by whatever it's in. */
export const Icon = (p: IconProps) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    {...omit(p, "name", "path")}
    class={["raea-icon", p.class]}
  >
    <path d={p.path ?? ICONS[p.name!]} />
  </svg>
);
