"use client";
import { Fragment, type ReactNode, useEffect } from "react";
import { typing } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import { Dialog, type DialogProps } from "./dialog.tsx";
import "../css/viewer.css";

type Own<T extends { id: string }> = {
  /** the ones it's among, in the order they're gone through */
  items: T[];
  /** the one that's shown. It may be one that isn't among them */
  value: T;
  onChange: (item: T) => void;
  /** the thing itself: a video, a picture, or somebody else's player */
  media: (item: T) => ReactNode;
  /** what's known of it, beside it */
  children: ReactNode;
  /** what can be done with it, at the bottom, after the way to the next */
  foot?: ReactNode;
  /** a third column, as what people said of it */
  aside?: ReactNode;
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
export function Viewer<T extends { id: string }>({
  items,
  value,
  onChange,
  media,
  children,
  foot,
  aside,
  words,
  className,
  ...rest
}: ViewerProps<T>) {
  const i = items.findIndex((x) => x.id === value.id),
    turn = (by: number) => {
      const to = items[i + by];
      if (to) onChange(to);
    };
  // after every render, so it goes on from the one that's shown now
  useEffect(() => {
    const hear = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "ArrowLeft") turn(-1);
      if (e.key === "ArrowRight") turn(1);
    };
    addEventListener("keydown", hear);
    return () => removeEventListener("keydown", hear);
  });
  return (
    <Dialog
      wide
      {...rest}
      words={words}
      className={cx("raea-viewer", className)}
      data-aside={aside ? "" : undefined}
    >
      <div className="media">
        <Fragment key={value.id}>{media(value)}</Fragment>
      </div>
      <div className="told">
        {children}
        <footer>
          {items.length > 1 && (
            <>
              <IconButton
                icon="prev"
                label={words?.before ?? "Previous"}
                disabled={i < 1}
                onClick={() => turn(-1)}
              />
              <small>{words?.of?.(i + 1, items.length) ?? `${i + 1} of ${items.length}`}</small>
              <IconButton
                icon="next"
                label={words?.after ?? "Next"}
                disabled={i >= items.length - 1}
                onClick={() => turn(1)}
              />
            </>
          )}
          <span />
          {foot}
        </footer>
      </div>
      {aside}
    </Dialog>
  );
}
