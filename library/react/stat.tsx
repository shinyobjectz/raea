"use client";
import type { ComponentProps } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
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
export type StatProps = Own & Omit<ComponentProps<"button">, keyof Own>;
/** A number with what it counts, in a sentence or in `Stats`. */
export const Stat = ({ says, label, icon, tone, onOpen, className, ...rest }: StatProps) => (
  <button
    type="button"
    disabled={!onOpen}
    onClick={() => onOpen?.()}
    {...rest}
    className={cx("raea raea-stat", className)}
    data-tone={tone}
  >
    {icon && <Icon name={icon} />}
    <b>{says}</b> <span>{label}</span>
  </button>
);
/** Numbers that are the point: a card each, across the whole line. */
export const Stats = ({ className, ...rest }: ComponentProps<"div">) => (
  <div {...rest} className={cx("raea raea-stats", className)} />
);
