import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import { call } from "./call.ts";
import "../css/divider.css";

/** How wide the panels on its left and its right are, in pixels. One that isn't sized is left out. */
export type Sizes = [left?: number, right?: number];
type Own = {
  /** what it changes: "Width of the comments" */
  label: string;
  /** how wide they are now. It's read when a drag begins, so it may measure them */
  sizes: Sizes;
  /** the narrowest either may get */
  least?: number;
  onChange: (sizes: Sizes) => void;
  /** it was clicked twice: they go back to how they were */
  onReset?: () => void;
};
export type DividerProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** The edge between two panels, to drag. The arrow keys move it, and two clicks put it back. */
export const Divider = (p: DividerProps) => {
  const move = () => {
    const [left, right] = p.sizes,
      to = (n: number | undefined) => n && Math.max(p.least ?? 240, n);
    return (by: number) => p.onChange([to(left && left + by), to(right && right - by)]);
  };
  return (
    // biome-ignore lint/a11y: a separator that moves is one to focus on
    <div
      {...omit(p, "label", "sizes", "least", "onChange", "onReset")}
      class={["raea raea-divider", p.class]}
      role="separator"
      aria-orientation="vertical"
      aria-label={p.label}
      tabindex="0"
      onPointerDown={(e) => {
        call(p.onPointerDown, e);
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
        call(p.onKeyDown, e);
        const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        move()(by);
      }}
      onDblClick={(e) => {
        call(p.onDblClick, e);
        p.onReset?.();
      }}
    />
  );
};
