import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import "../css/chip.css";

type Own = {
  /** whether it's on. Left out, it's a button like any other: one that opens a menu, say */
  value?: boolean;
  onChange?: (on: boolean) => void;
  icon?: IconName;
  /** a word beside its name */
  note?: JSX.Element;
  /** takes it off. It's something that's held then, and not a button */
  onRemove?: () => void;
  words?: { remove?: string };
};
export type ChipProps = Own & Omit<JSX.IntrinsicElements["button"], keyof Own>;
/** One of a few things that can each be on or off, or one that's held and can be taken off. */
export function Chip(p: ChipProps) {
  const rest = omit(p, "value", "onChange", "icon", "note", "onRemove", "words", "children"),
    Inside = () => (
      <>
        {p.icon && <Icon name={p.icon} />}
        {p.children}
        {p.note && <small>{p.note}</small>}
      </>
    );
  return (
    <Show
      when={p.onRemove}
      fallback={
        <button
          type="button"
          aria-pressed={p.value === undefined ? undefined : p.value ? "true" : "false"}
          onClick={() => p.onChange?.(!p.value)}
          {...rest}
          class={["raea raea-chip", p.class]}
        >
          <Inside />
        </button>
      }
    >
      <span {...(rest as JSX.IntrinsicElements["span"])} class={["raea raea-chip", p.class]}>
        <Inside />
        <IconButton
          icon="close"
          label={p.words?.remove ?? "Remove"}
          onClick={() => p.onRemove!()}
        />
      </span>
    </Show>
  );
}
