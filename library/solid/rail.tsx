import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import "../css/rail.css";

type Own = {
  title?: string;
  /** how many there are. With more than four there are buttons to go along by */
  count: number;
  words?: {
    back?: string;
    on?: string;
  };
};
export type RailProps = Own & Omit<JSX.IntrinsicElements["section"], keyof Own>;
/** A few that belong together, to go along. `--wide` is how wide each is. */
export function Rail(p: RailProps) {
  let row!: HTMLDivElement;
  const along = (way: number) =>
    row.scrollBy({
      left: way * row.clientWidth * 0.8,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  return (
    <section
      aria-label={p.title}
      {...omit(p, "title", "count", "words", "children")}
      class={["raea raea-rail", p.class]}
    >
      <Show when={p.title || p.count > 4}>
        <header>
          <h3>{p.title}</h3>
          <small>{p.count}</small>
          <Show when={p.count > 4}>
            <IconButton icon="prev" label={p.words?.back ?? "Back"} onClick={() => along(-1)} />
            <IconButton icon="next" label={p.words?.on ?? "On"} onClick={() => along(1)} />
          </Show>
        </header>
      </Show>
      <div ref={row}>{p.children}</div>
    </section>
  );
}
