"use client";
import { type ComponentProps, Fragment, type ReactNode, useState } from "react";
import "../css/base.css";
import { Button } from "./button.tsx";
import { cx } from "./cx.ts";
import "../css/timeline.css";

type Own<T> = {
  /** what happened, newest first. Those of one `day` go under one heading: "Today" */
  items: T[];
  /** what it's called */
  label: string;
  /** how many are shown until more are asked for: 12 unless you say */
  most?: number;
  /** usually a `TimelineEntry` */
  children: (item: T) => ReactNode;
  words?: {
    /** said while there's nothing */
    empty?: string;
    more?: string;
    less?: string;
  };
};
export type TimelineProps<T extends { id: string; day: string }> = Own<T> &
  Omit<ComponentProps<"section">, keyof Own<T>>;
/** What happened, by day. */
export function Timeline<T extends { id: string; day: string }>({
  items,
  label,
  most = 12,
  children,
  words,
  className,
  ...rest
}: TimelineProps<T>) {
  const [all, setAll] = useState(false),
    shown = all ? items : items.slice(0, most);
  return (
    <section
      role="feed"
      {...rest}
      aria-label={label}
      className={cx("raea raea-timeline", className)}
    >
      {!items.length && (
        <>
          <h2>{label}</h2>
          <p className="line">{words?.empty ?? "What’s made, said and approved shows up here."}</p>
        </>
      )}
      {[...new Set(shown.map((x) => x.day))].map((day) => (
        <section key={day} aria-label={day}>
          <h2>{day}</h2>
          {shown
            .filter((x) => x.day === day)
            .map((x) => (
              <Fragment key={x.id}>{children(x)}</Fragment>
            ))}
        </section>
      ))}
      {items.length > most && (
        <Button kind="ghost" onClick={() => setAll(!all)}>
          {all ? (words?.less ?? "Show less") : (words?.more ?? "Show earlier")}
        </Button>
      )}
    </section>
  );
}

type OwnEntry = {
  title: ReactNode;
  /** a picture of what it was done in */
  lead?: ReactNode;
  /** whose that is, before its name */
  whose?: ReactNode;
  onOpen?: () => void;
};
export type TimelineEntryProps = OwnEntry & Omit<ComponentProps<"article">, keyof OwnEntry>;
/** One sitting: the picture of what it was done in, its name, and then what was done. Its children are `TimelineLine`s, and a
 *  `Comment` for what somebody said. */
export const TimelineEntry = ({
  title,
  lead,
  whose,
  onOpen,
  children,
  ...rest
}: TimelineEntryProps) => (
  <article {...rest}>
    {lead}
    <div>
      <b>
        {whose}
        {onOpen ? (
          <button type="button" onClick={() => onOpen()}>
            {title}
          </button>
        ) : (
          title
        )}
      </b>
      {children}
    </div>
  </article>
);

type OwnLine = {
  /** the face of who did it. Without one it's a word more about the line before */
  lead?: ReactNode;
  /** when, in words */
  note?: string;
};
export type TimelineLineProps = OwnLine & Omit<ComponentProps<"p">, keyof OwnLine>;
/** What somebody did, in a line. */
export const TimelineLine = ({ lead, note, children, className, ...rest }: TimelineLineProps) =>
  lead ? (
    <p {...rest} className={cx("line", className)}>
      {lead}
      <span>{children}</span>
      {note && <time>{note}</time>}
    </p>
  ) : (
    <p {...rest} className={cx("word", className)}>
      {children}
    </p>
  );
