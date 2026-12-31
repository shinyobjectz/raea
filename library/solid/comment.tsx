import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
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
  tags?: JSX.Element;
  /** something came of it, so it steps back */
  done?: boolean;
  /** it's the one that's being looked at */
  active?: boolean;
  /** goes to what it was said of */
  onOpen?: () => void;
  /** what can be done with it: buttons, on its corner while it's pointed at */
  children?: JSX.Element;
};
export type CommentProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** What somebody said: the frame it was said of, the person on its corner, and their words coming out of them. */
export const Comment = (p: CommentProps) => (
  <div
    {...omit(p, "who", "text", "still", "tags", "done", "active", "onOpen", "children")}
    class={["raea raea-comment", p.class]}
    data-still={p.still ? "" : undefined}
    data-done={p.done ? "" : undefined}
    data-active={p.active ? "" : undefined}
  >
    {p.still && <Thumb src={p.still} />}
    <Face photo={p.who.photo} />
    <div class="bubble">
      <svg viewBox="0 0 8 10" aria-hidden="true">
        <path d="M8 0v10H0C4 9 7 6 8 0Z" />
      </svg>
      <span class="by">
        <b>{p.who.name}</b>
        {p.tags}
      </span>
      {p.onOpen ? (
        <button type="button" class="text" onClick={() => p.onOpen!()}>
          {p.text}
        </button>
      ) : (
        <span class="text">{p.text}</span>
      )}
    </div>
    <span class="more">{p.children}</span>
  </div>
);

type OwnAnswer = {
  who: { name: string; photo?: string };
  /** in place of their photo */
  lead?: JSX.Element;
  /** a picture of how it is now */
  still?: string;
  children: JSX.Element;
  words?: { still?: string };
};
export type AnswerProps = OwnAnswer & Omit<JSX.IntrinsicElements["div"], keyof OwnAnswer>;
/** What was done about a comment, under it. It has no bubble, so what was done isn't taken for something said. */
export const Answer = (p: AnswerProps) => (
  <div
    {...omit(p, "who", "lead", "still", "words", "children")}
    class={["raea raea-answer", p.class]}
  >
    {p.lead ?? <Face photo={p.who.photo} />}
    <p>
      <b>{p.who.name}</b> {p.children}
    </p>
    {p.still && <Thumb src={p.still} label={p.words?.still ?? "How it is now"} />}
  </div>
);

/** Comments, an `<li>` each. What belongs to one is under it in its `<li>`, with the class `raea-under`: somebody's reply, the
 *  line to write one, or a button. */
export const Comments = (p: JSX.IntrinsicElements["ol"]) => (
  <ol {...omit(p, "children")} class={["raea raea-comments", p.class]}>
    {p.children}
  </ol>
);
