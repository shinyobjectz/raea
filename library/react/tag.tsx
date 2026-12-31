"use client";
import type { ComponentProps } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/tag.css";

/** How something stands: it went wrong, it's due, it's ready for you, it's done, or nobody need do anything. */
export type Tone = "bad" | "soon" | "you" | "good" | "calm";
type Own = {
  /** how it stands, or 0 to 5 for one of the six colours that tell factors apart. Without one it's ink */
  tone?: Tone | number;
  /** takes it off. It's something that's held then, and not a button */
  onRemove?: () => void;
  words?: { remove?: string };
};
export type TagProps = Own & Omit<ComponentProps<"button">, keyof Own>;
/** A word or two on a colour of its own. With an `onClick` it's a button, and `aria-pressed` says whether it's on. */
export function Tag({ tone, onRemove, words, className, children, ...rest }: TagProps) {
  const is = { className: cx("raea raea-tag", className), "data-tone": tone };
  if (rest.onClick && !onRemove)
    return (
      <button type="button" {...rest} {...is}>
        {children}
      </button>
    );
  return (
    <span {...(rest as ComponentProps<"span">)} {...is}>
      {children}
      {onRemove && (
        <button type="button" aria-label={words?.remove ?? "Remove"} onClick={() => onRemove()}>
          <Icon name="close" />
        </button>
      )}
    </span>
  );
}

export type TagsProps = {
  items: { id: string; label: string; tone?: Tone | number }[];
  /** how many are shown. How many more there are is said after them */
  most?: number;
  onRemove?: (id: string) => void;
  words?: { takeOff?: (label: string) => string; more?: (n: number) => string };
};
/** Tags one after another, on whatever line they're in. */
export function Tags({ items, most = items.length, onRemove, words }: TagsProps) {
  const more = items.length - most;
  return (
    <>
      {items.slice(0, most).map((i) => (
        <Tag
          key={i.id}
          tone={i.tone}
          onRemove={onRemove && (() => onRemove(i.id))}
          words={{ remove: words?.takeOff?.(i.label) ?? `Take off ${i.label}` }}
        >
          {i.label}
        </Tag>
      ))}
      {more > 0 && <small>{words?.more ? words.more(more) : `+${more}`}</small>}
    </>
  );
}
