import type { ComponentProps } from "react";
import { ICONS, type IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";

type Own = {
  name?: IconName;
  /** one of your own: a path in a 24 by 24 square */
  path?: string;
};
export type IconProps = Own & Omit<ComponentProps<"svg">, keyof Own>;
/** A small picture that goes by a name. What it stands for is said by whatever it's in. */
export const Icon = ({ name, path, className, ...rest }: IconProps) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...rest} className={cx("raea-icon", className)}>
    <path d={path ?? ICONS[name!]} />
  </svg>
);
