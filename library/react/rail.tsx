"use client";
import { type ComponentProps, useRef } from "react";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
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
export type RailProps = Own & Omit<ComponentProps<"section">, keyof Own>;
/** A few that belong together, to go along. `--wide` is how wide each is. */
export function Rail({ title, count, words, children, className, ...rest }: RailProps) {
  const row = useRef<HTMLDivElement>(null),
    along = (way: number) =>
      row.current!.scrollBy({
        left: way * row.current!.clientWidth * 0.8,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
  return (
    <section aria-label={title} {...rest} className={cx("raea raea-rail", className)}>
      {(title || count > 4) && (
        <header>
          <h3>{title}</h3>
          <small>{count}</small>
          {count > 4 && (
            <>
              <IconButton icon="prev" label={words?.back ?? "Back"} onClick={() => along(-1)} />
              <IconButton icon="next" label={words?.on ?? "On"} onClick={() => along(1)} />
            </>
          )}
        </header>
      )}
      <div ref={row}>{children}</div>
    </section>
  );
}
