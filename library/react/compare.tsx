"use client";
import type { ComponentProps, CSSProperties } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/compare.css";

type Own = {
  /** pictures of one frame, the same shape */
  before: string;
  after: string;
  /** where the line is, 0 to 100: `after` is to its right */
  value: number;
  onChange: (value: number) => void;
  words?: {
    before?: string;
    after?: string;
    /** the line, for somebody who can't see it */
    line?: string;
  };
};
export type CompareProps = Own & Omit<ComponentProps<"div">, keyof Own | "children">;
/** The same frame before and after a change, with a line to drag between them. */
export function Compare({
  before,
  after,
  value,
  onChange,
  words,
  style,
  className,
  ...rest
}: CompareProps) {
  const was = words?.before ?? "Before",
    is = words?.after ?? "After";
  return (
    <div
      {...rest}
      className={cx("raea raea-compare", className)}
      style={{ "--at": `${value}%`, ...style } as CSSProperties}
    >
      <img src={before} alt={was} />
      <div className="after">
        <img src={after} alt={is} />
      </div>
      <i className="line" />
      <span>{was}</span>
      <span>{is}</span>
      <input
        type="range"
        aria-label={words?.line ?? `${was} or ${is}`}
        min={0}
        max={100}
        step={0.1}
        value={value}
        onChange={(e) => onChange(+e.currentTarget.value)}
      />
    </div>
  );
}
