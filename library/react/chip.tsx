"use client";
import type { ComponentProps, ReactNode } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/chip.css";

type Own = {
  /** whether it's on. Left out, it's a button like any other: one that opens a menu, say */
  value?: boolean;
  onChange?: (on: boolean) => void;
  icon?: IconName;
  /** a word beside its name */
  note?: ReactNode;
  /** takes it off. It's something that's held then, and not a button */
  onRemove?: () => void;
  words?: { remove?: string };
};
export type ChipProps = Own & Omit<ComponentProps<"button">, keyof Own>;
/** One of a few things that can each be on or off, or one that's held and can be taken off. */
export function Chip({
  value,
  onChange,
  icon,
  note,
  onRemove,
  words,
  className,
  children,
  ...rest
}: ChipProps) {
  const inside = (
    <>
      {icon && <Icon name={icon} />}
      {children}
      {note && <small>{note}</small>}
    </>
  );
  if (onRemove)
    return (
      <span {...(rest as ComponentProps<"span">)} className={cx("raea raea-chip", className)}>
        {inside}
        <IconButton icon="close" label={words?.remove ?? "Remove"} onClick={() => onRemove()} />
      </span>
    );
  return (
    <button
      type="button"
      aria-pressed={value}
      onClick={() => onChange?.(!value)}
      {...rest}
      className={cx("raea raea-chip", className)}
    >
      {inside}
    </button>
  );
}
