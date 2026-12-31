import type { ComponentProps, CSSProperties } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/thumb.css";

type Own = {
  src?: string;
  /** what's there while there's no picture, unless there are children */
  icon?: IconName;
  /** what the picture shows, if that isn't said beside it */
  label?: string;
  /** how tall it is, in pixels: 48, unless it's in something that says otherwise */
  size?: number;
};
export type ThumbProps = Own & Omit<ComponentProps<"span">, keyof Own>;
/** A small picture that stands for a video or a file. */
export const Thumb = ({
  src,
  icon = "clapper",
  label = "",
  size,
  className,
  style,
  children,
  ...rest
}: ThumbProps) => (
  <span
    {...rest}
    className={cx("raea raea-thumb", className)}
    style={{ "--size": size && `${size}px`, ...style } as CSSProperties}
  >
    {src ? <img src={src} alt={label} /> : (children ?? <Icon name={icon} />)}
  </span>
);
