import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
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
  style?: JSX.CSSProperties;
};
export type ThumbProps = Own & Omit<JSX.IntrinsicElements["span"], keyof Own>;
/** A small picture that stands for a video or a file. */
export const Thumb = (p: ThumbProps) => (
  <span
    {...omit(p, "src", "icon", "label", "size", "children")}
    class={["raea raea-thumb", p.class]}
    style={{ "--size": p.size && `${p.size}px`, ...p.style }}
  >
    <Show when={p.src} fallback={p.children ?? <Icon name={p.icon ?? "clapper"} />}>
      <img src={p.src} alt={p.label ?? ""} />
    </Show>
  </span>
);
