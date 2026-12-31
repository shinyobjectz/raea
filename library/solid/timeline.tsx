import type { JSX } from "@solidjs/web";
import { createSignal, For, omit, Show } from "solid-js";
import "../css/base.css";
import { Button } from "./button.tsx";
import "../css/timeline.css";

type Own<T> = {
  /** what happened, newest first. Those of one `day` go under one heading: "Today" */
  items: T[];
  /** what it's called */
  label: string;
  /** how many are shown until more are asked for: 12 unless you say */
  most?: number;
  /** usually a `TimelineEntry` */
  children: (item: () => T) => JSX.Element;
  words?: {
    /** said while there's nothing */
    empty?: string;
    more?: string;
    less?: string;
  };
};
export type TimelineProps<T extends { id: string; day: string }> = Own<T> &
  Omit<JSX.IntrinsicElements["section"], keyof Own<T>>;
/** What happened, by day. */
export function Timeline<T extends { id: string; day: string }>(p: TimelineProps<T>) {
  const [all, setAll] = createSignal(false),
    most = () => p.most ?? 12,
    shown = () => (all() ? p.items : p.items.slice(0, most())),
    days = () => [...new Set(shown().map((x) => x.day))];
  return (
    <section
      role="feed"
      {...omit(p, "items", "label", "most", "children", "words")}
      aria-label={p.label}
      class={["raea raea-timeline", p.class]}
    >
      <Show when={!p.items.length}>
        <h2>{p.label}</h2>
        <p class="line">{p.words?.empty ?? "What’s made, said and approved shows up here."}</p>
      </Show>
      <For each={days()}>
        {(day) => (
          <section aria-label={day}>
            <h2>{day}</h2>
            <For each={shown().filter((x) => x.day === day)} keyed={(x) => x.id}>
              {(x) => p.children(x)}
            </For>
          </section>
        )}
      </For>
      <Show when={p.items.length > most()}>
        <Button kind="ghost" onClick={() => setAll(!all())}>
          {all() ? (p.words?.less ?? "Show less") : (p.words?.more ?? "Show earlier")}
        </Button>
      </Show>
    </section>
  );
}

type OwnEntry = {
  title: JSX.Element;
  /** a picture of what it was done in */
  lead?: JSX.Element;
  /** whose that is, before its name */
  whose?: JSX.Element;
  onOpen?: () => void;
};
export type TimelineEntryProps = OwnEntry & Omit<JSX.IntrinsicElements["article"], keyof OwnEntry>;
/** One sitting: the picture of what it was done in, its name, and then what was done. Its children are `TimelineLine`s, and a
 *  `Comment` for what somebody said. */
export const TimelineEntry = (p: TimelineEntryProps) => (
  <article {...omit(p, "title", "lead", "whose", "onOpen", "children")} class={p.class}>
    {p.lead}
    <div>
      <b>
        {p.whose}
        {p.onOpen ? (
          <button type="button" onClick={() => p.onOpen!()}>
            {p.title}
          </button>
        ) : (
          p.title
        )}
      </b>
      {p.children}
    </div>
  </article>
);

type OwnLine = {
  /** the face of who did it. Without one it's a word more about the line before */
  lead?: JSX.Element;
  /** when, in words */
  note?: string;
};
export type TimelineLineProps = OwnLine & Omit<JSX.IntrinsicElements["p"], keyof OwnLine>;
/** What somebody did, in a line. */
export const TimelineLine = (p: TimelineLineProps) => (
  <Show
    when={p.lead}
    fallback={
      <p {...omit(p, "lead", "note", "children")} class={["word", p.class]}>
        {p.children}
      </p>
    }
  >
    {(lead) => (
      <p {...omit(p, "lead", "note", "children")} class={["line", p.class]}>
        {lead()}
        <span>{p.children}</span>
        {p.note && <time>{p.note}</time>}
      </p>
    )}
  </Show>
);
