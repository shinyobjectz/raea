import type { JSX } from "@solidjs/web";
import { createMemo, createUniqueId, omit, Show } from "solid-js";
import "../css/base.css";
import "../css/row.css";

type Own = {
  /** a picture, an icon or a face, before its name */
  lead?: JSX.Element;
  title: JSX.Element;
  /** a word about it, under its name */
  note?: JSX.Element;
  /** pressing it anywhere but on what's in `children` */
  onOpen?: () => void;
  /** its children are one switch or input, and pressing it anywhere is pressing that */
  control?: boolean;
  /** what pressing it does: "Open", and its title */
  words?: { open?: string };
};
export type RowProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** One thing in a list: a picture, its name, a word about it, and what can be done with it. */
export const Row = (p: RowProps) => {
  const rest = omit(p, "lead", "title", "note", "onOpen", "control", "words", "children"),
    id = createUniqueId(),
    title = createMemo(() => p.title),
    /** it isn't only words, so the button is called by what's drawn */
    drawn = () => !p.words?.open && typeof title() !== "string",
    Inside = () => (
      <>
        {p.lead}
        <div>
          <b id={p.onOpen && drawn() ? id : undefined}>{title()}</b>
          {p.note && <small>{p.note}</small>}
        </div>
        {p.children}
      </>
    );
  return (
    <Show
      when={p.control}
      fallback={
        <div {...rest} class={["raea raea-row", p.class]}>
          {p.onOpen && (
            <button
              type="button"
              class="over"
              id={drawn() ? `${id}-open` : undefined}
              aria-label={p.words?.open ?? (drawn() ? "Open" : `Open ${title()}`)}
              aria-labelledby={drawn() ? `${id}-open ${id}` : undefined}
              onClick={() => p.onOpen!()}
            />
          )}
          <Inside />
        </div>
      }
    >
      <label {...(rest as JSX.IntrinsicElements["label"])} class={["raea raea-row", p.class]}>
        <Inside />
      </label>
    </Show>
  );
};
/** Rows in one card, with a line between them. */
export const Rows = (p: JSX.IntrinsicElements["div"]) => (
  <div {...omit(p, "children")} class={["raea raea-rows", p.class]}>
    {p.children}
  </div>
);
