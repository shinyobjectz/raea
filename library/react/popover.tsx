"use client";
import { type ComponentProps, type ReactNode, useId } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/popover.css";

type Own = {
  /** draws what opens it, which needs the id as its `popoverTarget` */
  button: (id: string) => ReactNode;
};
export type PopoverProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** What opens under a button. */
export function Popover({ button, className, ...rest }: PopoverProps) {
  const id = useId();
  return (
    <>
      {button(id)}
      <div popover="auto" {...rest} id={id} className={cx("raea raea-popover", className)} />
    </>
  );
}
