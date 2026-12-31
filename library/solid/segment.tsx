import type { JSX } from "@solidjs/web";
import { For, omit } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/segment.css";

type Own<T extends string> = {
  items: { id: T; label: JSX.Element; icon?: IconName; count?: number }[];
  /** the one that's so */
  value: T;
  onChange: (id: T) => void;
  /** what's being chosen */
  label: string;
};
export type SegmentProps<T extends string> = Own<T> &
  Omit<JSX.IntrinsicElements["span"], keyof Own<T>>;
/** A choice between two or three things, one of which is so. */
export const Segment = <T extends string>(p: SegmentProps<T>) => (
  <span
    role="group"
    {...omit(p, "items", "value", "onChange", "label")}
    aria-label={p.label}
    class={["raea raea-segment", p.class]}
  >
    <For each={p.items} keyed={(i) => i.id}>
      {(i) => (
        <button
          type="button"
          aria-pressed={i().id === p.value ? "true" : "false"}
          onClick={() => p.onChange(i().id)}
        >
          {i().icon && <Icon name={i().icon} />}
          <span>{i().label}</span>
          {i().count !== undefined && <small>{i().count}</small>}
        </button>
      )}
    </For>
  </span>
);
