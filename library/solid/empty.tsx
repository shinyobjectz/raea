import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import "../css/empty.css";

type Own = {
  /** a drawing over the words */
  lead?: JSX.Element;
  /** what would change that: a `Button` */
  action?: JSX.Element;
};
export type EmptyProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** Nothing's here: why, and what would change that. */
export const Empty = (p: EmptyProps) => (
  <div {...omit(p, "lead", "action", "children")} class={["raea raea-empty", p.class]}>
    {p.lead}
    <p>{p.children}</p>
    {p.action}
  </div>
);
