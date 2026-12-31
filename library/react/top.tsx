"use client";
import type { ComponentProps, ReactNode } from "react";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import "../css/top.css";

type Own = {
  /** what it's called: the page's one `<h1>`, unless you give an element of your own */
  title: ReactNode;
  /** before its name: whose it is */
  lead?: ReactNode;
  onBack?: () => void;
  /** pressing its name */
  onTitle?: () => void;
  /** after its name */
  beside?: ReactNode;
  /** in the middle: a `Segment`. In a narrow window it's on a line of its own */
  tabs?: ReactNode;
  words?: { back?: string; title?: string };
};
export type TopProps = Own & Omit<ComponentProps<"header">, keyof Own>;
/** The top of a page: the way back, whose it is and what it's called, where you are in it, and what it can do. */
export function Top({
  title,
  lead,
  onBack,
  onTitle,
  beside,
  tabs,
  words,
  className,
  children,
  ...rest
}: TopProps) {
  const name = (
    <>
      {lead}
      {typeof title === "string" ? <h1>{title}</h1> : title}
    </>
  );
  return (
    <header
      {...rest}
      className={cx("raea raea-top", className)}
      data-tabbed={tabs ? "" : undefined}
    >
      {onBack && <IconButton icon="back" label={words?.back ?? "Back"} onClick={() => onBack()} />}
      {onTitle ? (
        <button type="button" className="who" title={words?.title} onClick={() => onTitle()}>
          {name}
        </button>
      ) : (
        <span className="who">{name}</span>
      )}
      {beside}
      {tabs}
      <span className="does">{children}</span>
    </header>
  );
}
