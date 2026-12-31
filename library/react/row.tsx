"use client";
import { type ComponentProps, type ReactNode, useId } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/row.css";

type Own = {
  /** a picture, an icon or a face, before its name */
  lead?: ReactNode;
  title: ReactNode;
  /** a word about it, under its name */
  note?: ReactNode;
  /** pressing it anywhere but on what's in `children` */
  onOpen?: () => void;
  /** its children are one switch or input, and pressing it anywhere is pressing that */
  control?: boolean;
  /** what pressing it does: "Open", and its title */
  words?: { open?: string };
};
export type RowProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** One thing in a list: a picture, its name, a word about it, and what can be done with it. */
export function Row({
  lead,
  title,
  note,
  onOpen,
  control,
  words,
  className,
  children,
  ...rest
}: RowProps) {
  const its = cx("raea raea-row", className),
    id = useId(),
    /** it isn't only words, so the button is called by what's drawn */
    drawn = !words?.open && typeof title !== "string",
    inside = (
      <>
        {lead}
        <div>
          <b id={onOpen && drawn ? id : undefined}>{title}</b>
          {note && <small>{note}</small>}
        </div>
        {children}
      </>
    );
  if (control)
    return (
      <label {...(rest as ComponentProps<"label">)} className={its}>
        {inside}
      </label>
    );
  return (
    <div {...rest} className={its}>
      {onOpen && (
        <button
          type="button"
          className="over"
          id={drawn ? `${id}-open` : undefined}
          aria-label={words?.open ?? (drawn ? "Open" : `Open ${title}`)}
          aria-labelledby={drawn ? `${id}-open ${id}` : undefined}
          onClick={() => onOpen()}
        />
      )}
      {inside}
    </div>
  );
}
/** Rows in one card, with a line between them. */
export const Rows = ({ className, ...rest }: ComponentProps<"div">) => (
  <div {...rest} className={cx("raea raea-rows", className)} />
);
