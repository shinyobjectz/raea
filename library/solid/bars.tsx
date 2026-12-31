import type { JSX } from "@solidjs/web";
import { For, omit } from "solid-js";
import "../css/base.css";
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
export type MeterProps = OwnMeter & Omit<JSX.IntrinsicElements["span"], keyof OwnMeter>;
/** How much there is of something, as a line that fills. */
export const Meter = (p: MeterProps) => (
  <span
    role={p.label ? "img" : undefined}
    aria-label={p.label}
    {...omit(p, "parts", "full", "label")}
    class={["raea raea-meter", p.class]}
  >
    <For each={p.parts.filter((x) => x.value)}>
      {(x) => (
        <i
          data-tone={x.tone}
          style={{ width: `${Math.min(100, (x.value / (p.full || 1)) * 100)}%` }}
        />
      )}
    </For>
  </span>
);

export type Bar = {
  id: string;
  label: string;
  value: number;
  /** the value in words */
  says: JSX.Element;
  /** a word more, after that */
  note?: JSX.Element;
  /** a picture, before its name */
  lead?: JSX.Element;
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
  children?: (item: T) => JSX.Element;
};
export type BarsProps<T extends Bar = Bar> = Own<T> &
  Omit<JSX.IntrinsicElements["div"], keyof Own<T>>;
/** How far each of a few goes, as lines to compare. `--columns` is how wide its columns are. */
export const Bars = <T extends Bar>(p: BarsProps<T>) => {
  const full = () => p.full ?? Math.max(...p.items.map((x) => x.value));
  const Inside = (x: { of: T }) => (
    <>
      {x.of.lead}
      <span class="name">{x.of.label}</span>
      <Meter parts={[{ value: x.of.value }]} full={full()} />
      <b>{x.of.says}</b>
      {x.of.note && <small>{x.of.note}</small>}
      {p.children?.(x.of)}
    </>
  );
  return (
    <div {...omit(p, "items", "full", "onOpen", "children")} class={["raea raea-bars", p.class]}>
      <For each={p.items}>
        {(x) =>
          p.onOpen ? (
            <button
              type="button"
              data-id={x.id}
              data-dim={x.dim ? "" : undefined}
              data-tip={x.tip}
              onClick={() => p.onOpen!(x.id)}
            >
              <Inside of={x} />
            </button>
          ) : (
            <div data-dim={x.dim ? "" : undefined} data-tip={x.tip}>
              <Inside of={x} />
            </div>
          )
        }
      </For>
    </div>
  );
};
