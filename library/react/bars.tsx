"use client";
import type { ComponentProps, ReactNode } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import type { Tone } from "./tag.tsx";
import "../css/bars.css";

type OwnMeter = {
  /** each in its colour, one after another: ink without a `tone`, and soft for `calm` */
  parts: { value: number; tone?: Tone }[];
  /** what a full line is */
  full: number;
  /** what it says, for somebody who can't see it, unless that's beside it */
  label?: string;
};
export type MeterProps = OwnMeter & Omit<ComponentProps<"span">, keyof OwnMeter>;
/** How much there is of something, as a line that fills. */
export const Meter = ({ parts, full, label, className, ...rest }: MeterProps) => (
  <span
    role={label ? "img" : undefined}
    aria-label={label}
    {...rest}
    className={cx("raea raea-meter", className)}
  >
    {parts
      .filter((x) => x.value)
      .map((x, i) => (
        <i
          key={i}
          data-tone={x.tone}
          style={{ width: `${Math.min(100, (x.value / (full || 1)) * 100)}%` }}
        />
      ))}
  </span>
);

export type Bar = {
  id: string;
  label: string;
  value: number;
  /** the value in words */
  says: ReactNode;
  /** a word more, after that */
  note?: ReactNode;
  /** a picture, before its name */
  lead?: ReactNode;
  /** shown when it's pointed at, where the page has a `Tooltip` */
  tip?: string;
  /** it counts for less: it's over, or there's little to go by */
  dim?: boolean;
};
type Own<T extends Bar> = {
  items: T[];
  /** what a full line is: the largest value unless you say */
  full?: number;
  /** pressing one. Each is a button then, and has nothing in `children` that's pressed */
  onOpen?: (id: string) => void;
  /** more of one, at its end */
  children?: (item: T) => ReactNode;
};
export type BarsProps<T extends Bar = Bar> = Own<T> & Omit<ComponentProps<"div">, keyof Own<T>>;
/** How far each of a few goes, as lines to compare. `--columns` is how wide its columns are. */
export const Bars = <T extends Bar>({
  items,
  full = Math.max(...items.map((x) => x.value)),
  onOpen,
  children,
  className,
  ...rest
}: BarsProps<T>) => (
  <div {...rest} className={cx("raea raea-bars", className)}>
    {items.map((x) => {
      const inside = (
        <>
          {x.lead}
          <span className="name">{x.label}</span>
          <Meter parts={[{ value: x.value }]} full={full} />
          <b>{x.says}</b>
          {x.note && <small>{x.note}</small>}
          {children?.(x)}
        </>
      );
      return onOpen ? (
        <button
          key={x.id}
          type="button"
          data-id={x.id}
          data-dim={x.dim ? "" : undefined}
          data-tip={x.tip}
          onClick={() => onOpen(x.id)}
        >
          {inside}
        </button>
      ) : (
        <div key={x.id} data-dim={x.dim ? "" : undefined} data-tip={x.tip}>
          {inside}
        </div>
      );
    })}
  </div>
);
