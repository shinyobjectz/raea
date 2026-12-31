import type { JSX } from "@solidjs/web";
import { For, omit, Show } from "solid-js";
import "../css/base.css";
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
export type TagProps = Own & Omit<JSX.IntrinsicElements["button"], keyof Own>;
/** A word or two on a colour of its own. With an `onClick` it's a button, and `aria-pressed` says whether it's on. */
export function Tag(p: TagProps) {
  const rest = omit(p, "tone", "onRemove", "words", "children");
  return (
    <Show
      when={!p.onRemove && p.onClick}
      fallback={
        <span
          {...(rest as JSX.IntrinsicElements["span"])}
          class={["raea raea-tag", p.class]}
          data-tone={p.tone}
        >
          {p.children}
          <Show when={p.onRemove}>
            <button
              type="button"
              aria-label={p.words?.remove ?? "Remove"}
              onClick={() => p.onRemove!()}
            >
              <Icon name="close" />
            </button>
          </Show>
        </span>
      }
    >
      <button type="button" {...rest} class={["raea raea-tag", p.class]} data-tone={p.tone}>
        {p.children}
      </button>
    </Show>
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
export const Tags = (p: TagsProps) => {
  const more = () => p.items.length - (p.most ?? p.items.length);
  return (
    <>
      <For each={p.items.slice(0, p.most)} keyed={(i) => i.id}>
        {(i) => (
          <Tag
            tone={i().tone}
            onRemove={p.onRemove && (() => p.onRemove!(i().id))}
            words={{ remove: p.words?.takeOff?.(i().label) ?? `Take off ${i().label}` }}
          >
            {i().label}
          </Tag>
        )}
      </For>
      {more() > 0 && <small>{p.words?.more ? p.words.more(more()) : <>+{more()}</>}</small>}
    </>
  );
};
