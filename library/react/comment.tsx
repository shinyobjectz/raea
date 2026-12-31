"use client";
import type { ComponentProps, ReactNode } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Face } from "./face.tsx";
import { Thumb } from "./thumb.tsx";
import "../css/comment.css";

type Own = {
  who: { name: string; photo?: string };
  /** their own words */
  text: string;
  /** a picture of the moment it was said of */
  still?: string;
  /** beside their name: when, and what of */
  tags?: ReactNode;
  /** something came of it, so it steps back */
  done?: boolean;
  /** it's the one that's being looked at */
  active?: boolean;
  /** goes to what it was said of */
  onOpen?: () => void;
  /** what can be done with it: buttons, on its corner while it's pointed at */
  children?: ReactNode;
};
export type CommentProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** What somebody said: the frame it was said of, the person on its corner, and their words coming out of them. */
export const Comment = ({
  who,
  text,
  still,
  tags,
  done,
  active,
  onOpen,
  children,
  className,
  ...rest
}: CommentProps) => (
  <div
    {...rest}
    className={cx("raea raea-comment", className)}
    data-still={still ? "" : undefined}
    data-done={done ? "" : undefined}
    data-active={active ? "" : undefined}
  >
    {still && <Thumb src={still} />}
    <Face photo={who.photo} />
    <div className="bubble">
      <svg viewBox="0 0 8 10" aria-hidden="true">
        <path d="M8 0v10H0C4 9 7 6 8 0Z" />
      </svg>
      <span className="by">
        <b>{who.name}</b>
        {tags}
      </span>
      {onOpen ? (
        <button type="button" className="text" onClick={() => onOpen()}>
          {text}
        </button>
      ) : (
        <span className="text">{text}</span>
      )}
    </div>
    <span className="more">{children}</span>
  </div>
);

type OwnAnswer = {
  who: { name: string; photo?: string };
  /** in place of their photo */
  lead?: ReactNode;
  /** a picture of how it is now */
  still?: string;
  children: ReactNode;
  words?: { still?: string };
};
export type AnswerProps = OwnAnswer & Omit<ComponentProps<"div">, keyof OwnAnswer>;
/** What was done about a comment, under it. It has no bubble, so what was done isn't taken for something said. */
export const Answer = ({ who, lead, still, words, children, className, ...rest }: AnswerProps) => (
  <div {...rest} className={cx("raea raea-answer", className)}>
    {lead ?? <Face photo={who.photo} />}
    <p>
      <b>{who.name}</b> {children}
    </p>
    {still && <Thumb src={still} label={words?.still ?? "How it is now"} />}
  </div>
);

/** Comments, an `<li>` each. What belongs to one is under it in its `<li>`, with the class `raea-under`: somebody's reply, the
 *  line to write one, or a button. */
export const Comments = ({ className, ...rest }: ComponentProps<"ol">) => (
  <ol {...rest} className={cx("raea raea-comments", className)} />
);
