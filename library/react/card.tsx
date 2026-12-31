"use client";
import { type ComponentProps, type ReactNode, useId } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/card.css";

type Own = {
  title: ReactNode;
  /** a word about it, under its name */
  note?: ReactNode;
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
export type CardProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** One of a few things that go by a picture: what it looks like, over what it's called. The picture is its children. */
export function Card({
  title,
  note,
  kind = "flat",
  onOpen,
  value = false,
  onChange,
  words,
  className,
  children,
  ...rest
}: CardProps) {
  const id = useId(),
    /** it isn't only words, so the tick is called by what's drawn */
    drawn = !words?.pick && typeof title !== "string",
    named = onChange && drawn ? id : undefined;
  return (
    <div
      {...rest}
      className={cx("raea raea-card", className)}
      data-kind={kind}
      data-on={value ? "" : undefined}
    >
      <button
        type="button"
        aria-pressed={onChange && !onOpen ? value : undefined}
        onClick={() => (onOpen ? onOpen() : onChange?.(!value))}
      >
        {/* what's drawn on a raised one is said by its title and its note */}
        <span className="art" aria-hidden={kind === "raised" || undefined}>
          {children}
        </span>
        {kind === "tall" ? (
          named ? (
            <span id={named}>{title}</span>
          ) : (
            title
          )
        ) : (
          <b id={named}>
            {title}
            {kind === "raised" && <Icon name="next" />}
          </b>
        )}
        {note && <small>{note}</small>}
      </button>
      {onChange && (
        <button
          type="button"
          className="tick"
          role="checkbox"
          aria-checked={value}
          id={drawn ? `${id}-pick` : undefined}
          aria-label={words?.pick ?? (drawn ? "Pick" : `Pick ${title}`)}
          aria-labelledby={drawn ? `${id}-pick ${id}` : undefined}
          onClick={() => onChange(!value)}
        >
          <span>
            <Icon name="check" />
          </span>
        </button>
      )}
    </div>
  );
}
/** Cards in a grid. `--least` is how narrow one may get. */
export const Cards = ({ className, ...rest }: ComponentProps<"div">) => (
  <div {...rest} className={cx("raea raea-cards", className)} />
);
