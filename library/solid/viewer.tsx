import type { JSX } from "@solidjs/web";
import { createMemo, omit, onCleanup, Show, untrack } from "solid-js";
import { typing } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { Dialog, type DialogProps } from "./dialog.tsx";
import "../css/viewer.css";

type Own<T extends { id: string }> = {
  /** the ones it's among, in the order they're gone through */
  items: T[];
  /** the one that's shown. It may be one that isn't among them */
  value: T;
  onChange: (item: T) => void;
  /** the thing itself: a video, a picture, or somebody else's player */
  media: (item: T) => JSX.Element;
  /** what's known of it, beside it */
  children: JSX.Element;
  /** what can be done with it, at the bottom, after the way to the next */
  foot?: JSX.Element;
  /** a third column, as what people said of it */
  aside?: JSX.Element;
  words?: DialogProps["words"] & {
    before?: string;
    after?: string;
    /** where it is among them */
    of?: (n: number, all: number) => string;
  };
};
export type ViewerProps<T extends { id: string }> = Own<T> & Omit<DialogProps, keyof Own<T>>;
/** One of a few things up close, with the others on either side. The arrow keys go through them, but not while
 *  something is being typed. */
export function Viewer<T extends { id: string }>(p: ViewerProps<T>) {
  const aside = createMemo(() => p.aside),
    i = () => p.items.findIndex((x) => x.id === p.value.id),
    turn = (by: number) => {
      const to = p.items[i() + by];
      if (to) p.onChange(to);
    },
    hear = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "ArrowLeft") turn(-1);
      if (e.key === "ArrowRight") turn(1);
    };
  addEventListener("keydown", hear);
  onCleanup(() => removeEventListener("keydown", hear));
  return (
    <Dialog
      wide
      {...omit(p, "items", "value", "onChange", "media", "children", "foot", "aside")}
      class={["raea-viewer", p.class]}
      data-aside={aside() ? "" : undefined}
    >
      <div class="media">
        {/* a video doesn't begin again when only what's known of it changed */}
        <Show when={p.value.id} keyed>
          {untrack(() => p.media(p.value))}
        </Show>
      </div>
      <div class="told">
        {p.children}
        <footer>
          <Show when={p.items.length > 1}>
            <IconButton
              icon="prev"
              label={p.words?.before ?? "Previous"}
              disabled={i() < 1}
              onClick={() => turn(-1)}
            />
            <small>
              {p.words?.of?.(i() + 1, p.items.length) ?? `${i() + 1} of ${p.items.length}`}
            </small>
            <IconButton
              icon="next"
              label={p.words?.after ?? "Next"}
              disabled={i() >= p.items.length - 1}
              onClick={() => turn(1)}
            />
          </Show>
          <span />
          {p.foot}
        </footer>
      </div>
      {aside()}
    </Dialog>
  );
}
