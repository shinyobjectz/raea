"use client";
import type { ComponentProps, ReactNode } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/segment.css";

type Own<T extends string> = {
  items: { id: T; label: ReactNode; icon?: IconName; count?: number }[];
  /** the one that's so */
  value: T;
  onChange: (id: T) => void;
  /** what's being chosen */
  label: string;
};
export type SegmentProps<T extends string> = Own<T> & Omit<ComponentProps<"span">, keyof Own<T>>;
/** A choice between two or three things, one of which is so. */
export const Segment = <T extends string>({
  items,
  value,
  onChange,
  label,
  className,
  ...rest
}: SegmentProps<T>) => (
  <span role="group" {...rest} aria-label={label} className={cx("raea raea-segment", className)}>
    {items.map((i) => (
      <button key={i.id} type="button" aria-pressed={i.id === value} onClick={() => onChange(i.id)}>
        {i.icon && <Icon name={i.icon} />}
        <span>{i.label}</span>
        {i.count !== undefined && <small>{i.count}</small>}
      </button>
    ))}
  </span>
);
