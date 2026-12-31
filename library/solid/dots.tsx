import type { JSX } from "@solidjs/web";
import { createMemo, For, omit } from "solid-js";
import { lanes, scale } from "../core/scale.ts";
import "../css/base.css";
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
export type DotsProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** Where each of many stands against what's usual. */
export function Dots(p: DotsProps) {
  const line = createMemo(() => scale(p.rows.flatMap((r) => r.items.map((x) => x.value)))),
    says = (n: number) => p.format?.(n) ?? `${n < 10 ? n.toFixed(1) : Math.round(n)}×`,
    called = (x: DotItem) =>
      p.words?.its?.(says(x.value), x.label) ?? `${says(x.value)} its usual: ${x.label}`;
  return (
    <div {...omit(p, "rows", "onOpen", "format", "words")} class={["raea raea-dots", p.class]}>
      <For each={p.rows}>
        {(row) => {
          const named = createMemo(() =>
            lanes(
              row.items.filter((x) => x.named),
              (x) => line().at(x.value),
            ),
          );
          return (
            <>
              <span>
                <b>{row.title}</b>
                <small>{row.note}</small>
              </span>
              <div style={{ height: `${24 + 56 * (named().count || 1)}px` }}>
                <For each={line().ticks}>
                  {(t) => (
                    <i data-usual={t === 1 ? "" : undefined} style={{ left: `${line().at(t)}%` }} />
                  )}
                </For>
                <For each={row.items.filter((x) => !x.named)}>
                  {(x) => (
                    <button
                      type="button"
                      class="dot"
                      data-id={x.id}
                      style={{ left: `${line().at(x.value)}%` }}
                      aria-label={called(x)}
                      data-tip={`${says(x.value)} · ${x.label}`}
                      data-pic={x.still}
                      onClick={() => p.onOpen?.(x.id, row.id)}
                    />
                  )}
                </For>
                <For each={named().placed}>
                  {({ item, x, lane }) => (
                    <button
                      type="button"
                      class="named"
                      data-id={item.id}
                      data-tone={item.tone}
                      style={{
                        left: `${x}%`,
                        height: `${64 + lane * 56}px`,
                        "z-index": 9 - lane,
                      }}
                      aria-label={called(item)}
                      data-tip={item.tip ?? item.label}
                      onClick={() => p.onOpen?.(item.id, row.id)}
                    >
                      {item.still ? (
                        <img src={item.still} alt="" loading="lazy" />
                      ) : (
                        <Icon name="play" />
                      )}
                      <b>{says(item.value)}</b>
                    </button>
                  )}
                </For>
              </div>
            </>
          );
        }}
      </For>
      <span />
      <div class="ticks">
        <For each={line().ticks}>
          {(t) => (
            <small style={{ left: `${line().at(t)}%` }}>
              {t === 1 ? (p.words?.usual ?? "usual") : (p.format?.(t) ?? `${t}×`)}
            </small>
          )}
        </For>
      </div>
    </div>
  );
}
