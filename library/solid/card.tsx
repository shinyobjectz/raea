import type { JSX } from "@solidjs/web";
import { createMemo, createUniqueId, omit, Show } from "solid-js";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/card.css";

type Own = {
  title: JSX.Element;
  /** a word about it, under its name */
  note?: JSX.Element;
  /** `flat` is a picture with a name under it, `tall` is for a video or a page, and `raised` is a card that holds both */
  kind?: "flat" | "tall" | "raised";
  onOpen?: () => void;
  /** whether it's picked */
  value?: boolean;
  /** picks it, by a tick in its corner. Without an `onOpen`, pressing it anywhere does */
  onChange?: (on: boolean) => void;
  /** what the tick is called: "Pick", and its title */
  words?: { pick?: string };
};
export type CardProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** One of a few things that go by a picture: what it looks like, over what it's called. The picture is its children. */
export const Card = (p: CardProps) => {
  const on = () => (p.value ? "true" : "false"),
    id = createUniqueId(),
    title = createMemo(() => p.title),
    /** it isn't only words, so the tick is called by what's drawn */
    drawn = () => !p.words?.pick && typeof title() !== "string",
    named = () => (p.onChange && drawn() ? id : undefined);
  return (
    <div
      {...omit(p, "title", "note", "kind", "onOpen", "value", "onChange", "words", "children")}
      class={["raea raea-card", p.class]}
      data-kind={p.kind ?? "flat"}
      data-on={p.value ? "" : undefined}
    >
      <button
        type="button"
        aria-pressed={p.onChange && !p.onOpen ? on() : undefined}
        onClick={() => (p.onOpen ? p.onOpen() : p.onChange?.(!p.value))}
      >
        {/* what's drawn on a raised one is said by its title and its note */}
        <span class="art" aria-hidden={p.kind === "raised" ? "true" : undefined}>
          {p.children}
        </span>
        {p.kind === "tall" ? (
          <Show when={named()} fallback={title()}>
            <span id={id}>{title()}</span>
          </Show>
        ) : (
          <b id={named()}>
            {title()}
            {p.kind === "raised" && <Icon name="next" />}
          </b>
        )}
        {p.note && <small>{p.note}</small>}
      </button>
      <Show when={p.onChange}>
        <button
          type="button"
          class="tick"
          role="checkbox"
          aria-checked={on()}
          id={drawn() ? `${id}-pick` : undefined}
          aria-label={p.words?.pick ?? (drawn() ? "Pick" : `Pick ${title()}`)}
          aria-labelledby={drawn() ? `${id}-pick ${id}` : undefined}
          onClick={() => p.onChange!(!p.value)}
        >
          <span>
            <Icon name="check" />
          </span>
        </button>
      </Show>
    </div>
  );
};
/** Cards in a grid. `--least` is how narrow one may get. */
export const Cards = (p: JSX.IntrinsicElements["div"]) => (
  <div {...omit(p, "children")} class={["raea raea-cards", p.class]}>
    {p.children}
  </div>
);
