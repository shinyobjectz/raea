"use client";
import type { ComponentProps } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/divider.css";

/** How wide the panels on its left and its right are, in pixels. One that isn't sized is left out. */
export type Sizes = [left?: number, right?: number];
type Own = {
  /** what it changes: "Width of the comments" */
  label: string;
  /** how wide they are now */
  sizes: Sizes;
  /** the narrowest either may get */
  least?: number;
  onChange: (sizes: Sizes) => void;
  /** it was clicked twice: they go back to how they were */
  onReset?: () => void;
};
export type DividerProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** The edge between two panels, to drag. The arrow keys move it, and two clicks put it back. */
export function Divider({
  label,
  sizes,
  least = 240,
  onChange,
  onReset,
  onPointerDown,
  onKeyDown,
  onDoubleClick,
  className,
  ...rest
}: DividerProps) {
  const move = () => {
    const [left, right] = sizes,
      to = (n: number | undefined) => n && Math.max(least, n);
    return (by: number) => onChange([to(left && left + by), to(right && right - by)]);
  };
  return (
    // biome-ignore lint/a11y: a separator that moves is one to focus on
    <div
      {...rest}
      className={cx("raea raea-divider", className)}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        if (e.button) return;
        e.preventDefault();
        const el = e.currentTarget,
          to = move(),
          from = e.clientX,
          drag = (e: PointerEvent) => to(e.clientX - from);
        el.setPointerCapture(e.pointerId);
        el.addEventListener("pointermove", drag);
        el.addEventListener(
          "lostpointercapture",
          () => el.removeEventListener("pointermove", drag),
          { once: true },
        );
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        move()(by);
      }}
      onDoubleClick={(e) => {
        onDoubleClick?.(e);
        onReset?.();
      }}
    />
  );
}
