import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import "../css/section.css";

type Own = {
  title: JSX.Element;
  /** how many are in it */
  count?: number;
};
export type SectionProps = Own & Omit<JSX.IntrinsicElements["section"], keyof Own>;
/** A part of a page under its own heading. */
export const Section = (p: SectionProps) => (
  <section {...omit(p, "title", "count", "children")} class={["raea raea-section", p.class]}>
    <h2>
      {p.title}
      {p.count !== undefined && <small>{p.count}</small>}
    </h2>
    {p.children}
  </section>
);
