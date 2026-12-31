import type { JSX } from "@solidjs/web";
import { createUniqueId, omit } from "solid-js";
import "../css/base.css";
import "../css/popover.css";

type Own = {
  /** draws what opens it, which needs the id as its `popovertarget` */
  button: (id: string) => JSX.Element;
};
export type PopoverProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** What opens under a button. */
export function Popover(p: PopoverProps) {
  const id = createUniqueId();
  return (
    <>
      {p.button(id)}
      <div
        popover="auto"
        {...omit(p, "button", "children")}
        id={id}
        class={["raea raea-popover", p.class]}
      >
        {p.children}
      </div>
    </>
  );
}
