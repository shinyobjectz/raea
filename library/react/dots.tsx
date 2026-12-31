"use client";
import { type ComponentProps, Fragment, type ReactNode } from "react";
import { lanes, scale } from "../core/scale.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/dots.css";

export type DotItem = {
  id: string;
  /** how many times the usual it is: 1 is the usual, and nothing is 0 */
  value: number;
  /** what it's called, said aloud and shown when it's pointed at */
  label: string;
  /** more of it than that, shown when one with a picture is pointed at */
  tip?: string;
  still?: string;
  /** it's one of those that are talked about: its picture is shown, with how far it went */
  named?: boolean;
  /** how it did */
  tone?: "good" | "bad";
};
export type DotRow = {
  id: string;
  title?: string;
  note?: string;
  items: DotItem[];
};
type Own = {
  rows: DotRow[];
  onOpen?: (id: string, row: string) => void;
  /** a value in words, everywhere it's said: "12×" */
  format?: (value: number) => string;
  words?: { usual?: string; its?: (value: string, label: string) => string };
};
export type DotsProps = Own & Omit<ComponentProps<"div">, keyof Own | "children">;
/** Where each of many stands against what's usual. */
export function Dots({ rows, onOpen, format, words, className, ...rest }: DotsProps) {
  const line = scale(rows.flatMap((r) => r.items.map((x) => x.value))),
    says = (n: number) => format?.(n) ?? `${n < 10 ? n.toFixed(1) : Math.round(n)}×`,
    called = (x: DotItem) =>
      words?.its?.(says(x.value), x.label) ?? `${says(x.value)} its usual: ${x.label}`,
    ticks = (one: (t: number, left: string) => ReactNode) =>
      line.ticks.map((t) => one(t, `${line.at(t)}%`));
  return (
    <div {...rest} className={cx("raea raea-dots", className)}>
      {rows.map((row) => {
        const named = lanes(
          row.items.filter((x) => x.named),
          (x) => line.at(x.value),
        );
        return (
          <Fragment key={row.id}>
            <span>
              <b>{row.title}</b>
              <small>{row.note}</small>
            </span>
            <div style={{ height: `${24 + 56 * (named.count || 1)}px` }}>
              {ticks((t, left) => (
                <i key={t} data-usual={t === 1 ? "" : undefined} style={{ left }} />
              ))}
              {row.items
                .filter((x) => !x.named)
                .map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className="dot"
                    data-id={x.id}
                    style={{ left: `${line.at(x.value)}%` }}
                    aria-label={called(x)}
                    data-tip={`${says(x.value)} · ${x.label}`}
                    data-pic={x.still}
                    onClick={() => onOpen?.(x.id, row.id)}
                  />
                ))}
              {named.placed.map(({ item, x, lane }) => (
                <button
                  key={item.id}
                  type="button"
                  className="named"
                  data-id={item.id}
                  data-tone={item.tone}
                  style={{ left: `${x}%`, height: `${64 + lane * 56}px`, zIndex: 9 - lane }}
                  aria-label={called(item)}
                  data-tip={item.tip ?? item.label}
                  onClick={() => onOpen?.(item.id, row.id)}
                >
                  {item.still ? (
                    <img src={item.still} alt="" loading="lazy" />
                  ) : (
                    <Icon name="play" />
                  )}
                  <b>{says(item.value)}</b>
                </button>
              ))}
            </div>
          </Fragment>
        );
      })}
      <span />
      <div className="ticks">
        {ticks((t, left) => (
          <small key={t} style={{ left }}>
            {t === 1 ? (words?.usual ?? "usual") : (format?.(t) ?? `${t}×`)}
          </small>
        ))}
      </div>
    </div>
  );
}
