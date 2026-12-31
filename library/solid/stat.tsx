import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/stat.css";

type Own = {
  /** the number, in words: "2.4M" */
  says: string;
  /** what it counts, after it */
  label: string;
  icon?: IconName;
  /** how it did, which colours its icon. `--c` is any other colour for it */
  tone?: "good" | "bad";
  onOpen?: () => void;
};
export type StatProps = Own & Omit<JSX.IntrinsicElements["button"], keyof Own>;
/** A number with what it counts, in a sentence or in `Stats`. */
export const Stat = (p: StatProps) => (
  <button
    type="button"
    disabled={!p.onOpen}
    onClick={() => p.onOpen?.()}
    {...omit(p, "says", "label", "icon", "tone", "onOpen")}
    class={["raea raea-stat", p.class]}
    data-tone={p.tone}
  >
    {p.icon && <Icon name={p.icon} />}
    <b>{p.says}</b> <span>{p.label}</span>
  </button>
);
/** Numbers that are the point: a card each, across the whole line. */
export const Stats = (p: JSX.IntrinsicElements["div"]) => (
  <div {...omit(p, "children")} class={["raea raea-stats", p.class]}>
    {p.children}
  </div>
);
